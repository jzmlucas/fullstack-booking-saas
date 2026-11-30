import { randomUUID } from "node:crypto";
import { pool } from "./db";
import type { PoolClient } from "pg";

export type WhatsAppJobKind =
  | "confirmation"
  | "reminder_24h"
  | "reminder"
  | "reschedule"
  | "cancellation"
  | "response"
  | "chatbot"
  | "post_service"
  | "reengagement";

export type WhatsAppJobPayload = {
  tenantId: string;
  appointmentId?: string;
  customerId?: string;
  reengagementEventId?: string;
  kind: WhatsAppJobKind;
  priority: number;
  text?: string;
  recipient?: string;
  manual?: boolean;
  customerName?: string;
  responseType?: "confirm" | "reschedule" | "cancellation" | "invalid";
  outboxId?: string;
};

type EnqueueOptions = {
  delay?: number;
  priority?: number;
  jobId?: string;
};

function retryDelayMs(attempt: number) {
  return Math.min(5 * 60_000, 2 ** Math.min(attempt, 8) * 1_000);
}

/**
 * Publish one durable outbox record. The row is claimed in PostgreSQL first;
 * if Redis is down it returns to pending with backoff for the worker sweeper.
 */
export async function publishWhatsAppOutbox(outboxId: string) {
  if (!pool) return false;
  const claimed = await pool.query(
    `UPDATE whatsapp_job_outbox
        SET status='dispatching',dispatch_locked_at=NOW(),dispatch_attempts=dispatch_attempts+1,updated_at=NOW()
      WHERE id=$1
        AND ((status='pending' AND available_at<=NOW())
          OR (status='dispatching' AND dispatch_locked_at<NOW()-INTERVAL '2 minutes'))
      RETURNING id,job_kind,payload,priority,delay_ms,queue_generation,dispatch_attempts`,
    [outboxId]
  );
  const row = claimed.rows[0];
  if (!row) return false;

  let published = false;
  try {
    const { whatsappQueue } = await import("@/worker/queue");
    const jobId = `wa-${row.id}-${row.queue_generation}`;
    try {
      await whatsappQueue.add(
        row.job_kind,
        { ...(row.payload as WhatsAppJobPayload), outboxId: row.id },
        {
          priority: Number(row.priority),
          ...(Number(row.delay_ms) > 0 ? { delay: Number(row.delay_ms) } : {}),
          jobId,
        }
      );
      published = true;
    } catch (error) {
      // Redis did not confirm publication: make the durable row retryable.
      throw error;
    }
    // Keep "dispatching" if this DB write fails. The sweeper will re-publish
    // with the same BullMQ ID, avoiding a new job during the ambiguous window.
    await pool.query(
      `UPDATE whatsapp_job_outbox
          SET status='queued',dispatch_locked_at=NULL,queued_at=NOW(),updated_at=NOW(),last_error=NULL
        WHERE id=$1 AND status='dispatching'`,
      [row.id]
    );
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // If Redis accepted the job but persisting "queued" failed, leave the
    // dispatch lease for reconciliation instead of immediately publishing a
    // new generation. Only a Redis add failure reaches this recovery update.
    if (published) {
      console.error("[WhatsApp Outbox] published, but state update failed", { outboxId, error: message });
      return false;
    }
    await pool.query(
      `UPDATE whatsapp_job_outbox
          SET status='pending',dispatch_locked_at=NULL,
              available_at=NOW()+($2::int * INTERVAL '1 millisecond'),
              updated_at=NOW(),last_error=$3
        WHERE id=$1 AND status='dispatching'`,
      [row.id, retryDelayMs(Number(row.dispatch_attempts)), message.slice(0, 1000)]
    ).catch(() => {});
    console.error("[WhatsApp Outbox] publish deferred", { outboxId, error: message });
    return false;
  }
}

/** Keep an appointment response and its queue intent in the same DB commit. */
export async function insertWhatsAppResponseOutbox(
  client: PoolClient,
  job: Omit<WhatsAppJobPayload, "outboxId">,
  dedupeKey: string
): Promise<string> {
  const id = randomUUID();
  const result = await client.query(
    `INSERT INTO whatsapp_job_outbox(id,tenant_id,dedupe_key,job_kind,payload,priority,status)
     VALUES($1,$2,$3,'response',$4::jsonb,$5,'pending')
     ON CONFLICT(dedupe_key) DO UPDATE SET updated_at=whatsapp_job_outbox.updated_at
     RETURNING id`,
    [id,job.tenantId,dedupeKey,JSON.stringify({...job,kind:"response"}),job.priority]
  );
  return result.rows[0].id;
}

export async function enqueueWhatsApp(
  kind: WhatsAppJobKind,
  job: Omit<WhatsAppJobPayload, "outboxId">,
  options?: EnqueueOptions
) {
  const jobData = { ...job, kind };
  const priority = options?.priority ?? job.priority;

  if (!pool) {
    const { whatsappQueue } = await import("@/worker/queue");
    return whatsappQueue.add(kind, jobData, {
      priority,
      ...(options?.delay ? { delay: options.delay } : {}),
      ...(options?.jobId ? { jobId: options.jobId } : {}),
    });
  }

  const outboxId = randomUUID();
  const inserted = await pool.query(
    `INSERT INTO whatsapp_job_outbox
       (id,tenant_id,dedupe_key,job_kind,payload,priority,delay_ms,status)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,'pending')
     ON CONFLICT (dedupe_key) DO NOTHING
     RETURNING id,status`,
    [outboxId, job.tenantId, options?.jobId ?? null, kind, JSON.stringify(jobData), priority, options?.delay ?? 0]
  );
  let row = inserted.rows[0] || (await pool.query(
    `SELECT id,status FROM whatsapp_job_outbox WHERE dedupe_key=$1`,
    [options?.jobId]
  )).rows[0];

  if (!row) throw new Error("WHATSAPP_OUTBOX_INSERT_FAILED");
  if (kind === "reengagement" && ["failed", "blocked_quota", "skipped"].includes(row.status)) {
    const retried = await pool.query(
      `UPDATE whatsapp_job_outbox
          SET status='pending',payload=$2::jsonb,priority=$3,delay_ms=$4,
              queue_generation=queue_generation+1,available_at=NOW(),completed_at=NULL,
              updated_at=NOW(),last_error=NULL
        WHERE id=$1 AND status IN ('failed','blocked_quota','skipped')
        RETURNING id,status`,
      [row.id, JSON.stringify(jobData), priority, options?.delay ?? 0]
    );
    row = retried.rows[0] || row;
  }
  if (row.status === "pending") await publishWhatsAppOutbox(row.id);
  return { id: row.id, status: row.status };
}
