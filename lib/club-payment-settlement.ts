import type { Pool } from 'pg';
import { isClubPaymentEvent, nextClubPaymentState } from './club-payment-rules';
import { grantClubCycleCreditsTx } from './club-credit-grants';

async function reverseClubCycleCreditsTx(client: import('pg').PoolClient, tenantId: string, billingCycleId: string) {
  const allocations = await client.query(`SELECT a.id,COALESCE(SUM(l.delta),0)::int AS balance
    FROM club_credit_allocations a LEFT JOIN club_credit_ledger l ON l.tenant_id=a.tenant_id AND l.allocation_id=a.id
    WHERE a.tenant_id=$1 AND a.billing_cycle_id=$2 GROUP BY a.id FOR UPDATE OF a`, [tenantId,billingCycleId]);
  for (const allocation of allocations.rows) {
    const balance = Number(allocation.balance);
    if (balance <= 0) continue;
    await client.query(`INSERT INTO club_credit_ledger(tenant_id,allocation_id,delta,operation,operation_key)
      VALUES($1,$2,$3,'refund',$4) ON CONFLICT(operation_key) DO NOTHING`,
      [tenantId,allocation.id,-balance,`club:refund:${billingCycleId}:${allocation.id}`]);
  }
}
/** Call only after verifying the provider webhook's authenticity and mapping its payment ID to the correct merchant. */
export async function settleClubPayment(pool: Pool, args: {tenantId:string; providerPaymentId:string; eventId:string; eventType:string;provider?:'asaas'|'mercadopago'}) {
  if (!isClubPaymentEvent(args.eventType)) throw new Error('Unsupported payment event');
  if (!args.eventId || !args.providerPaymentId || !args.tenantId) throw new Error('Missing payment identity');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(`SELECT p.id,p.status,p.billing_cycle_id,p.amount_cents,c.subscription_id,c.starts_at,c.ends_at
      FROM club_payments p JOIN club_billing_cycles c ON c.id=p.billing_cycle_id AND c.tenant_id=p.tenant_id
      WHERE p.tenant_id=$1 AND p.provider=$3 AND p.provider_payment_id=$2 FOR UPDATE OF p,c`,[args.tenantId,args.providerPaymentId,args.provider || 'asaas']);
    if (found.rowCount !== 1) { await client.query('ROLLBACK'); return {result:'unmatched' as const}; }
    const payment=found.rows[0];
    const next=nextClubPaymentState(payment.status,args.eventType);
    if (next === payment.status) { await client.query('COMMIT'); return {result:'unchanged' as const}; }
    await client.query(`UPDATE club_payments SET status=$3,updated_at=now(),confirmed_at=CASE WHEN $3='confirmed' THEN COALESCE(confirmed_at,now()) ELSE confirmed_at END,provider_event_id=$4 WHERE tenant_id=$1 AND id=$2`,[args.tenantId,payment.id,next,args.eventId]);
    if(next==='confirmed') {
      await client.query(`UPDATE club_billing_cycles SET status='paid',paid_at=COALESCE(paid_at,now()) WHERE tenant_id=$1 AND id=$2`,[args.tenantId,payment.billing_cycle_id]);
      const pendingPlan = await client.query(`SELECT s.pending_plan_id,s.pending_plan_version_id FROM club_subscriptions s
        JOIN club_plans pp ON pp.tenant_id=s.tenant_id AND pp.id=s.pending_plan_id
        WHERE s.tenant_id=$1 AND s.id=$2 AND pp.price_cents=$3 FOR UPDATE OF s`, [args.tenantId, payment.subscription_id, payment.amount_cents]);
      const planId = pendingPlan.rows[0]?.pending_plan_id || null;
      const planVersionId = pendingPlan.rows[0]?.pending_plan_version_id || null;
      const activated = await client.query(`UPDATE club_subscriptions SET status=CASE WHEN cancel_at_period_end THEN 'cancel_at_period_end' ELSE 'active' END,
        plan_id=COALESCE($5,plan_id),plan_version_id=COALESCE($6,plan_version_id),
        pending_plan_id=CASE WHEN $5::uuid IS NULL THEN pending_plan_id ELSE NULL END,
        pending_plan_version_id=CASE WHEN $5::uuid IS NULL THEN pending_plan_version_id ELSE NULL END,
        period_start=$3,period_end=$4,last_payment_at=now(),updated_at=now()
        WHERE tenant_id=$1 AND id=$2 AND status NOT IN ('canceled','expired') RETURNING id`,[args.tenantId,payment.subscription_id,payment.starts_at,payment.ends_at,planId,planVersionId]);
      if (activated.rowCount) await grantClubCycleCreditsTx(client,args.tenantId,payment.billing_cycle_id);
    } else if(next==='refunded') {
      await client.query(`UPDATE club_billing_cycles SET status='refunded' WHERE tenant_id=$1 AND id=$2`,[args.tenantId,payment.billing_cycle_id]);
      await reverseClubCycleCreditsTx(client,args.tenantId,payment.billing_cycle_id);
    } else if(next==='overdue') {
      await client.query(`UPDATE club_billing_cycles SET status='overdue' WHERE tenant_id=$1 AND id=$2 AND status='pending'`,[args.tenantId,payment.billing_cycle_id]);
    }
    await client.query('COMMIT');return {result:'updated' as const,status:next};
  } catch(error) {await client.query('ROLLBACK');throw error;} finally {client.release();}
}
