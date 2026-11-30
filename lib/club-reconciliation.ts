import type { Pool } from 'pg';

/** Read-only diagnostic. Never changes financial state or contacts Asaas. */
export async function inspectClubReconciliation(pool: Pool, tenantId: string, options?: { limit?: number; staleHours?: number }) {
  const limit = Math.max(1, Math.min(100, options?.limit ?? 30));
  const staleHours = Math.max(1, Math.min(720, options?.staleHours ?? 24));
  const checks = [
    { code: 'webhook_unprocessed', severity: 'warning', sql: `
      SELECT id::text AS reference, event_type AS detail, received_at AS occurred_at
      FROM club_webhook_events WHERE tenant_id=$1 AND status IN ('pending','failed')
      AND received_at < now() - ($2::int * interval '1 hour')
      ORDER BY received_at ASC LIMIT $3` },
    { code: 'payment_without_provider_id', severity: 'warning', sql: `
      SELECT id::text AS reference, status AS detail, created_at AS occurred_at
      FROM club_payments WHERE tenant_id=$1 AND provider='asaas' AND provider_payment_id IS NULL
      AND created_at < now() - ($2::int * interval '1 hour')
      ORDER BY created_at ASC LIMIT $3` },
    { code: 'confirmed_payment_unpaid_cycle', severity: 'critical', sql: `
      SELECT p.id::text AS reference, c.status AS detail, p.updated_at AS occurred_at
      FROM club_payments p JOIN club_billing_cycles c ON c.id=p.billing_cycle_id AND c.tenant_id=p.tenant_id
      WHERE p.tenant_id=$1 AND p.status='confirmed' AND c.status <> 'paid'
      ORDER BY p.updated_at ASC LIMIT $3` },
    { code: 'paid_cycle_without_confirmed_payment', severity: 'critical', sql: `
      SELECT c.id::text AS reference, c.status AS detail, c.created_at AS occurred_at
      FROM club_billing_cycles c WHERE c.tenant_id=$1 AND c.status='paid'
      AND NOT EXISTS (SELECT 1 FROM club_payments p WHERE p.tenant_id=c.tenant_id
        AND p.billing_cycle_id=c.id AND p.status='confirmed')
      ORDER BY c.created_at ASC LIMIT $3` },
    { code: 'stuck_checkout', severity: 'warning', sql: `
      SELECT id::text AS reference, checkout_state AS detail, created_at AS occurred_at
      FROM club_subscriptions WHERE tenant_id=$1 AND checkout_state='provider_pending'
      AND created_at < now() - ($2::int * interval '1 hour')
      ORDER BY created_at ASC LIMIT $3` },
    { code: 'duplicate_provider_payment', severity: 'critical', sql: `
      SELECT min(id)::text AS reference, count(*)::text AS detail, min(created_at) AS occurred_at
      FROM club_payments WHERE tenant_id=$1 AND provider_payment_id IS NOT NULL
      GROUP BY provider,provider_payment_id HAVING count(*)>1
      ORDER BY min(created_at) ASC LIMIT $3` },
  ] as const;
  const results = await Promise.all(checks.map(async check => {
    const { rows } = await pool.query(check.sql, [tenantId, staleHours, limit + 1]);
    return { code: check.code, severity: check.severity, sample: rows.slice(0, limit).map(row => ({ reference: row.reference, detail: row.detail, occurredAt: row.occurred_at })), truncated: rows.length > limit };
  }));
  return { generatedAt: new Date().toISOString(), staleHours, limit, checks: results.map(r => ({ ...r, sampledCount: r.sample.length })),
    note: 'Diagnóstico local, sem consulta ao Asaas. Contagens são amostras limitadas; estados históricos, estornos e pagamentos parciais exigem revisão manual.' };
}
