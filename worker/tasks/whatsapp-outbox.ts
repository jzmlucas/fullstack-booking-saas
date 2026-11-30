import { redisConnection, withWhatsAppInstanceSlot } from "../queue";
import { commitQuota, processWhatsAppJob, releaseQuota } from "../messages";
import { getTenantWhatsappCredentials, statusInstancia, configurarWebhook } from "../../lib/whatsapp";
import { pool } from "../../lib/db";
import { reconcileBillingSubscriptions, runBillingMaintenance } from "../../lib/billing";
import { getAccessState } from "../../lib/billing-access";
import { renderTemplate } from "../../lib/whatsapp-template";
import { sendBillingLifecycleEmail, type BillingLifecycleEmailType } from "../../lib/email";
import { reconcileMercadoPagoClubPayments } from "../../lib/club-mercadopago-reconciliation";
import { processPaidAnalysisQueue } from "../../lib/ai-analysis-paid-worker";
import { reconcilePendingAnalysisPix } from "../../lib/ai-analysis-mp";
import { autoCompleteOverdueAppointments } from "../../lib/appointment-auto-completion";
import { enqueueWhatsApp, publishWhatsAppOutbox } from "../../lib/whatsapp-jobs";
import { decryptSecret } from "../../lib/secret-box";
import { syncChatbotKnowledge } from "../../lib/chatbot-ai";
import webpush from "web-push";

import { canSendWhatsApp } from "./appointment-messaging";
export async function clearJobReservation(job: any, status: string) {
  if (!pool || !job?.appointmentId) return;
  const fields: Record<string, string> = {
    reminder: `reminder_lock_at=NULL,last_reminder_status=$3`,
    reminder_24h: `reminder_24h_lock_at=NULL`,
    post_service: `post_service_lock_at=NULL`,
    confirmation: `whatsapp_confirmation_lock_at=NULL`,
  };
  const setClause = fields[job.kind];
  if (!setClause) return;
  const params = setClause.includes("$3")
    ? [job.appointmentId, job.tenantId, status === "blocked_billing" ? "BLOCKED" : "FAILED"]
    : [job.appointmentId, job.tenantId];
  await pool.query(
    `UPDATE appointments SET ${setClause},whatsapp_last_error=NULL
      WHERE id=$1 AND tenant_id=$2 AND ${job.kind === "reminder" ? "reminder_sent=false" : job.kind === "reminder_24h" ? "reminder_24h_sent=false" : job.kind === "post_service" ? "post_service_sent=false" : "whatsapp_confirmation_sent=false"}`,
    params
  );
}

export async function finishOutboxJob(job: any, outcome: string, error?: unknown) {
  if (!pool || !job?.data?.outboxId) return;
  const allowed = new Set(["sent", "blocked_billing", "blocked_quota", "skipped", "retrying"]);
  const status = allowed.has(outcome) ? outcome : "failed";
  await pool.query(
    `UPDATE whatsapp_job_outbox
        SET status=$2::varchar,dispatch_locked_at=NULL,completed_at=CASE WHEN $2::varchar IN ('sent','blocked_quota','skipped','failed') THEN NOW() ELSE NULL END,
            updated_at=NOW(),last_error=$3
      WHERE id=$1`,
    [job.data.outboxId, status, error ? String((error as any)?.message || error).slice(0, 1000) : null]
  );
}

export async function dispatchPendingWhatsAppJobs() {
  if (!pool) return;
  const { rows } = await pool.query(
    `SELECT id FROM whatsapp_job_outbox
      WHERE (status='pending' AND available_at<=NOW())
         OR (status='dispatching' AND dispatch_locked_at<NOW()-INTERVAL '2 minutes')
      ORDER BY priority,created_at
      LIMIT 100`
  );
  for (const row of rows) await publishWhatsAppOutbox(row.id);
}

export async function reconcileQueuedWhatsAppJobs() {
  if (!pool) return;
  const { rows } = await pool.query(
    `SELECT id,queue_generation,updated_at
       FROM whatsapp_job_outbox
      WHERE status='queued' AND updated_at<NOW()-INTERVAL '30 seconds'
      ORDER BY updated_at
      LIMIT 100`
  );
  const { whatsappQueue } = await import("../queue");
  for (const row of rows) {
    const queueJobId = `wa-${row.id}-${row.queue_generation}`;
    const queuedJob = await whatsappQueue.getJob(queueJobId);
    if (!queuedJob) {
      const reset = await pool.query(
        `UPDATE whatsapp_job_outbox
            SET status='pending',queue_generation=queue_generation+1,available_at=NOW(),updated_at=NOW(),last_error='Queue job missing; recovered from outbox'
          WHERE id=$1 AND status='queued' AND updated_at<NOW()-INTERVAL '10 minutes'
          RETURNING id`,
        [row.id]
      );
      if (reset.rows[0]) console.warn(`[whatsapp-outbox] recovered missing job ${row.id}`);
      continue;
    }
    const state = await queuedJob.getState();
    if (state === "completed") {
      const outcome = queuedJob.returnvalue?.outcome || "sent";
      await pool.query(
        `UPDATE whatsapp_job_outbox SET status=$2,completed_at=NOW(),updated_at=NOW(),dispatch_locked_at=NULL
          WHERE id=$1 AND status='queued'`,
        [row.id, ["sent", "blocked_billing", "blocked_quota", "skipped", "retrying"].includes(outcome) ? outcome : "sent"]
      );
    } else if (state === "failed" && queuedJob.attemptsMade >= Number(queuedJob.opts.attempts || 1)) {
      await pool.query(
        `UPDATE whatsapp_job_outbox SET status='failed',completed_at=NOW(),updated_at=NOW(),last_error=$2
          WHERE id=$1 AND status='queued'`,
        [row.id, String(queuedJob.failedReason || "WhatsApp job failed").slice(0, 1000)]
      );
    }
  }
}

export async function recoverBillingBlockedWhatsAppJobs() {
  if (!pool) return;
  const { rows } = await pool.query(
    `SELECT id,tenant_id,job_kind,payload
       FROM whatsapp_job_outbox
      WHERE status='blocked_billing' AND created_at>NOW()-INTERVAL '30 days'
      ORDER BY updated_at
      LIMIT 100`
  );
  const accessByTenant = new Map<string, boolean>();
  for (const row of rows) {
    let canSend = accessByTenant.get(row.tenant_id);
    if (canSend === undefined) {
      canSend = await canSendWhatsApp(row.tenant_id);
      accessByTenant.set(row.tenant_id, canSend);
    }
    if (!canSend) {
      await pool.query(`UPDATE whatsapp_job_outbox SET updated_at=NOW() WHERE id=$1 AND status='blocked_billing'`, [row.id]);
      continue;
    }
    const job = row.payload as any;
    if (job.appointmentId && ["confirmation", "reminder", "reminder_24h", "reschedule"].includes(row.job_kind)) {
      const { rows: appointments } = await pool.query(
        `SELECT status,start_at FROM appointments WHERE id=$1 AND tenant_id=$2`,
        [job.appointmentId, row.tenant_id]
      );
      const appointment = appointments[0];
      const isReminder = row.job_kind === "reminder" || row.job_kind === "reminder_24h";
      if (!appointment || appointment.status !== "confirmed" || (isReminder && new Date(appointment.start_at).getTime() <= Date.now())) {
        await pool.query(`UPDATE whatsapp_job_outbox SET status='skipped',completed_at=NOW(),updated_at=NOW(),last_error='Appointment no longer eligible after billing block' WHERE id=$1 AND status='blocked_billing'`, [row.id]);
        await clearJobReservation({ ...job, tenantId: row.tenant_id }, "skipped");
        continue;
      }
    }
    await pool.query(
      `UPDATE whatsapp_job_outbox
          SET status='pending',queue_generation=queue_generation+1,available_at=NOW(),updated_at=NOW(),last_error=NULL
        WHERE id=$1 AND status='blocked_billing'`,
      [row.id]
    );
  }
}

