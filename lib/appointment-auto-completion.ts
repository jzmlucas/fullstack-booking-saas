import type { Pool } from "pg";
import { syncClubCreditsAfterStatus } from "@/lib/club-appointment-sync";

export const APPOINTMENT_AUTO_COMPLETION_DELAY_HOURS = 3;
const APPOINTMENT_AUTO_COMPLETION_BATCH_SIZE = 500;

/**
 * Automatically finishes appointments three hours after their start, but only
 * while they are still confirmed. Manual completion, cancellation, and no-show
 * are terminal states and are never overwritten by this worker.
 */
export async function autoCompleteOverdueAppointments(pool: Pool, tenantId?: string) {
  const { rows: completed } = await pool.query<{ id: string; tenant_id: string; status: "completed" }>(`
    WITH overdue AS (
      SELECT a.id, a.tenant_id
        FROM appointments a
       WHERE a.status = 'confirmed'
         AND a.start_at <= NOW() - INTERVAL '${APPOINTMENT_AUTO_COMPLETION_DELAY_HOURS} hours'
         AND ($1::uuid IS NULL OR a.tenant_id = $1::uuid)
       ORDER BY a.start_at, a.id
       LIMIT ${APPOINTMENT_AUTO_COMPLETION_BATCH_SIZE}
       FOR UPDATE SKIP LOCKED
    )
    UPDATE appointments a
       SET status = 'completed',
           hold_expires_at = NULL,
           post_service_due_at = CASE
             WHEN EXISTS (
               SELECT 1 FROM tenant_settings ts
                WHERE ts.tenant_id = a.tenant_id
                  AND ts.post_service_message_enabled = true
             ) THEN NOW() + COALESCE((
               SELECT ts.post_service_delay_hours
                 FROM tenant_settings ts
                WHERE ts.tenant_id = a.tenant_id
             ), 24) * INTERVAL '1 hour'
             ELSE a.post_service_due_at
           END,
           post_service_sent = CASE
             WHEN EXISTS (
               SELECT 1 FROM tenant_settings ts
                WHERE ts.tenant_id = a.tenant_id
                  AND ts.post_service_message_enabled = true
             ) THEN false
             ELSE a.post_service_sent
           END,
           post_service_sent_at = CASE
             WHEN EXISTS (
               SELECT 1 FROM tenant_settings ts
                WHERE ts.tenant_id = a.tenant_id
                  AND ts.post_service_message_enabled = true
             ) THEN NULL
             ELSE a.post_service_sent_at
           END,
           post_service_lock_at = NULL,
           updated_at = NOW()
     FROM overdue
     WHERE a.tenant_id = overdue.tenant_id
       AND a.id = overdue.id
    RETURNING a.id, a.tenant_id, a.status
  `, [tenantId ?? null]);

  // Recover club credit synchronization failures from earlier attempts as well
  // as syncing appointments completed by this run.
  const { rows: pendingCreditSync } = await pool.query<{ id: string; tenant_id: string; status: "completed" | "cancelled" | "no_show" }>(`
    SELECT DISTINCT a.id, a.tenant_id, a.status
      FROM appointments a
      JOIN club_credit_ledger reserved
        ON reserved.tenant_id = a.tenant_id
       AND reserved.appointment_id = a.id
       AND reserved.operation = 'reserve'
     WHERE a.status IN ('completed', 'cancelled', 'no_show')
       AND ($1::uuid IS NULL OR a.tenant_id = $1::uuid)
       AND NOT EXISTS (
         SELECT 1 FROM club_credit_ledger settled
          WHERE settled.tenant_id = reserved.tenant_id
            AND settled.allocation_id = reserved.allocation_id
            AND settled.appointment_id = reserved.appointment_id
            AND settled.operation IN ('consume', 'release')
       )
     LIMIT 500
  `, [tenantId ?? null]);

  const byAppointment = new Map<string, { id: string; tenant_id: string; status: "completed" | "cancelled" | "no_show" }>();
  for (const row of [...completed, ...pendingCreditSync]) {
    byAppointment.set(`${row.tenant_id}:${row.id}`, row);
  }

  const failures: Array<{ appointmentId: string; tenantId: string; error: string }> = [];
  for (const row of byAppointment.values()) {
    try {
      const result = await syncClubCreditsAfterStatus(pool, row.tenant_id, row.id, row.status);
      if (result.failures.length) {
        failures.push({ appointmentId: row.id, tenantId: row.tenant_id, error: result.failures.join("; ") });
      }
    } catch (error) {
      failures.push({
        appointmentId: row.id,
        tenantId: row.tenant_id,
        error: error instanceof Error ? error.message : "Falha desconhecida",
      });
    }
  }

  return { completed: completed.length, creditSyncFailures: failures };
}
