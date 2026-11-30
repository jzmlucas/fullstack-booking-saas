import type { PoolClient } from 'pg';

/** Called within the same transaction that confirms the club payment.
 * Locks the billing cycle and uses unique allocations and ledger keys for idempotency.
 * This grants ONLY fixed credit benefits; unlimited/discount perks are evaluated at redemption.
 */
export async function grantClubCycleCreditsTx(client: PoolClient, tenantId: string, billingCycleId: string) {
  const cycle = await client.query(`SELECT c.id,c.subscription_id,c.ends_at,s.plan_id,s.status
    FROM club_billing_cycles c JOIN club_subscriptions s ON s.tenant_id=c.tenant_id AND s.id=c.subscription_id
    WHERE c.tenant_id=$1 AND c.id=$2 AND c.status='paid' FOR UPDATE OF c,s`, [tenantId,billingCycleId]);
  if (cycle.rowCount !== 1) throw new Error('Paid billing cycle not found');
  const {subscription_id,plan_id,ends_at,status} = cycle.rows[0];
  if (!['active','cancel_at_period_end'].includes(status)) throw new Error('Subscription not eligible for credit grants');
  const benefits = await client.query(`SELECT id,credits FROM club_plan_benefits
    WHERE tenant_id=$1 AND plan_id=$2 AND benefit_type='credits' AND credits>0 ORDER BY id`,[tenantId,plan_id]);
  let created = 0;
  for (const b of benefits.rows) {
    const allocation = await client.query(`INSERT INTO club_credit_allocations
      (tenant_id,subscription_id,billing_cycle_id,benefit_id,amount,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (tenant_id,billing_cycle_id,benefit_id) DO NOTHING RETURNING id`,
      [tenantId,subscription_id,billingCycleId,b.id,b.credits,ends_at]);
    if (allocation.rowCount === 0) continue;
    const allocationId = allocation.rows[0].id;
    await client.query(`INSERT INTO club_credit_ledger
      (tenant_id,allocation_id,delta,operation,operation_key)
      VALUES ($1,$2,$3,'grant',$4)`,
      [tenantId,allocationId,b.credits,`club:grant:${billingCycleId}:${b.id}`]);
    created++;
  }
  return {result:'granted' as const, allocationsCreated:created};
}
