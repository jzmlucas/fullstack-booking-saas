import type { Pool } from 'pg';
import { changeClubCredit } from '@/lib/club-credits';
import { decideClubCreditOnExit, type ClubPolicy } from '@/lib/club-cancellation-policy';

/** Reconcile reserved credits after an appointment status change. Retryable. */
export async function syncClubCreditsAfterStatus(pool: Pool, tenantId: string, appointmentId: string, status: string) {
  if (!['completed', 'cancelled', 'no_show'].includes(status)) return { processed: 0, failures: [] as string[] };
  const rows = await pool.query<{
    subscription_id: string; benefit_id: string; starts_at: Date; policies: ClubPolicy;
  }>(`
    SELECT DISTINCT a.subscription_id, a.benefit_id, ap.start_at AS starts_at, p.policies
    FROM club_credit_ledger l
    JOIN club_credit_allocations a ON a.tenant_id=l.tenant_id AND a.id=l.allocation_id
    JOIN club_subscriptions s ON s.tenant_id=a.tenant_id AND s.id=a.subscription_id
    JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
    JOIN appointments ap ON ap.tenant_id=l.tenant_id AND ap.id=l.appointment_id
    WHERE l.tenant_id=$1 AND l.appointment_id=$2 AND l.operation='reserve'
      AND NOT EXISTS (
        SELECT 1 FROM club_credit_ledger done
        WHERE done.tenant_id=l.tenant_id AND done.allocation_id=l.allocation_id
          AND done.appointment_id=l.appointment_id AND done.operation IN ('consume','release')
      )`, [tenantId, appointmentId]);
  const failures: string[] = [];
  let processed = 0;
  const eventTime = new Date();
  for (const row of rows.rows) {
    try {
      const action = status === 'completed' ? 'consume' : decideClubCreditOnExit({
        reason: status === 'no_show' ? 'no_show' : 'cancelled',
        appointmentStart: new Date(row.starts_at), eventTime, policy: row.policies ?? {},
      });
      await changeClubCredit(pool, {
        tenantId, appointmentId, subscriptionId: row.subscription_id, benefitId: row.benefit_id,
      }, action);
      processed++;
    } catch (error) { failures.push(error instanceof Error ? error.message : 'Falha desconhecida'); }
  }
  return { processed, failures };
}
