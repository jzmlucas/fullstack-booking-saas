import type { Pool } from 'pg';

/** Parts 30–32: tenant-scoped, bounded, read-only consistency audit. */
export async function auditClubIntegrity(pool: Pool, tenantId: string, limit = 50) {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(tenantId)) throw new Error('Invalid tenant');
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid limit');
  const checks = [
    { code: 'credits_negative_balance', severity: 'critical', sql: `
      SELECT a.id::text AS reference, COALESCE(SUM(l.delta),0)::text AS detail
      FROM club_credit_allocations a LEFT JOIN club_credit_ledger l
        ON l.tenant_id=a.tenant_id AND l.allocation_id=a.id
      WHERE a.tenant_id=$1 GROUP BY a.tenant_id,a.id
      HAVING COALESCE(SUM(l.delta),0)<0 ORDER BY a.id LIMIT $2` },
    { code: 'credits_grant_mismatch', severity: 'critical', sql: `
      SELECT a.id::text AS reference, COALESCE(SUM(l.delta) FILTER (WHERE l.operation='grant'),0)::text AS detail
      FROM club_credit_allocations a LEFT JOIN club_credit_ledger l
        ON l.tenant_id=a.tenant_id AND l.allocation_id=a.id
      WHERE a.tenant_id=$1 GROUP BY a.tenant_id,a.id,a.amount
      HAVING COALESCE(SUM(l.delta) FILTER (WHERE l.operation='grant'),0)<>a.amount
      ORDER BY a.id LIMIT $2` },
    { code: 'credits_reservation_without_appointment', severity: 'warning', sql: `
      SELECT l.id::text AS reference,l.operation AS detail FROM club_credit_ledger l
      WHERE l.tenant_id=$1 AND l.operation IN ('reserve','consume','release')
      AND l.appointment_id IS NULL ORDER BY l.created_at DESC,l.id DESC LIMIT $2` },
    { code: 'credits_duplicate_reservation', severity: 'critical', sql: `
      SELECT min(l.id)::text AS reference,count(*)::text AS detail
      FROM club_credit_ledger l WHERE l.tenant_id=$1 AND l.operation='reserve'
      AND l.appointment_id IS NOT NULL GROUP BY l.allocation_id,l.appointment_id
      HAVING count(*)>1 ORDER BY min(l.id) LIMIT $2` },
    { code: 'subscriptions_without_holder', severity: 'warning', sql: `
      SELECT s.id::text AS reference,s.status AS detail FROM club_subscriptions s
      WHERE s.tenant_id=$1 AND s.status IN ('active','grace','cancel_at_period_end')
      AND NOT EXISTS (SELECT 1 FROM club_subscription_members m
        WHERE m.tenant_id=s.tenant_id AND m.subscription_id=s.id AND m.role='holder')
      ORDER BY s.id LIMIT $2` },
    { code: 'subscriptions_multiple_live_cycles', severity: 'warning', sql: `
      SELECT min(c.id)::text AS reference,count(*)::text AS detail
      FROM club_billing_cycles c WHERE c.tenant_id=$1 AND c.status IN ('pending','overdue')
      GROUP BY c.subscription_id HAVING count(*)>1 ORDER BY min(c.id) LIMIT $2` },
    { code: 'webhooks_failed', severity: 'warning', sql: `
      SELECT e.id::text AS reference,e.event_type AS detail FROM club_webhook_events e
      WHERE e.tenant_id=$1 AND e.status='failed'
      ORDER BY e.received_at DESC,e.id DESC LIMIT $2` },
  ] as const;
  const results = [];
  // Sequential to avoid overloading a small tenant database.
  for (const check of checks) {
    const { rows } = await pool.query(check.sql, [tenantId, limit + 1]);
    results.push({code:check.code,severity:check.severity,items:rows.slice(0,limit),truncated:rows.length>limit});
  }
  return {generatedAt:new Date().toISOString(),limit,checks:results,
    note:'Read-only sampled audit. Findings require human investigation; no payments or credits are modified.'};
}
