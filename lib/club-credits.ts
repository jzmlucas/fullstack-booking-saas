import type { Pool, PoolClient } from 'pg';

type Action = 'reserve' | 'release' | 'consume';
type Input = { tenantId: string; subscriptionId: string; benefitId: string; appointmentId: string };

/** Credits are integer units. All operations are tenant-scoped and serialized per subscription. */
export async function changeClubCredit(pool: Pool, input: Input, action: Action) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await changeClubCreditTx(client, input, action);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally { client.release(); }
}

export async function changeClubCreditTx(client: PoolClient, input: Input, action: Action) {
  const {tenantId, subscriptionId, benefitId, appointmentId} = input;
  if (![tenantId, subscriptionId, benefitId, appointmentId].every(v => /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(v))) throw new Error('Invalid identifier');
  // Serialize ALL benefit operations for this subscription, including separate allocations.
  const sub = await client.query(`SELECT id,status,period_end FROM club_subscriptions WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[tenantId,subscriptionId]);
  if (sub.rowCount !== 1) throw new Error('Subscription not found');
  const appt = await client.query(`SELECT id,status,customer_id,service_id FROM appointments WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[tenantId,appointmentId]);
  if (appt.rowCount !== 1) throw new Error('Appointment not found');
  // Holder is eligible even when a legacy subscription lacks a holder membership row.
  // Dependents require both an explicit opt-in and a plan policy allowing sharing.
  const membership = await client.query(`SELECT 1 FROM club_subscriptions s
    JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
    WHERE s.tenant_id=$1 AND s.id=$2 AND (
      s.customer_id=$3 OR (
        COALESCE(p.policies->>'share_benefits_with_dependents','false')='true'
        AND EXISTS (SELECT 1 FROM club_subscription_members m
          WHERE m.tenant_id=s.tenant_id AND m.subscription_id=s.id
          AND m.customer_id=$3 AND m.role='dependent' AND m.benefits_enabled=true)
      )
    )`,[tenantId,subscriptionId,appt.rows[0].customer_id]);
  if (!membership.rowCount) throw new Error('Customer not authorized for club benefits');
  const benefit = await client.query(`SELECT id FROM club_plan_benefits WHERE tenant_id=$1 AND id=$2 AND benefit_type='credits' AND (service_id IS NULL OR service_id=$3) AND plan_id=(SELECT plan_id FROM club_subscriptions WHERE tenant_id=$1 AND id=$4)`,[tenantId,benefitId,appt.rows[0].service_id,subscriptionId]);
  if (!benefit.rowCount) throw new Error('Benefit does not cover appointment');
  const key = `club:${subscriptionId}:${benefitId}:${appointmentId}`;
  const existing = await client.query(`SELECT allocation_id,operation FROM club_credit_ledger WHERE tenant_id=$1 AND operation_key LIKE $2 ORDER BY created_at,id`,[tenantId,key+':%']);
  const ops = new Set(existing.rows.map(r=>r.operation));
  if (ops.has('consume')) { if (action==='consume') return {result:'unchanged' as const}; throw new Error('Credit already consumed'); }
  if (action==='reserve') {
    if (ops.has('reserve') && !ops.has('release')) return {result:'unchanged' as const};
    if (ops.has('release')) throw new Error('Reservation already released');
    if (!['active','cancel_at_period_end'].includes(sub.rows[0].status) || (sub.rows[0].period_end && new Date(sub.rows[0].period_end)<=new Date())) throw new Error('Subscription inactive');
    if (!['hold','confirmed'].includes(appt.rows[0].status)) throw new Error('Appointment not reservable');
    const alloc = await client.query(`SELECT a.id, (SELECT COALESCE(SUM(l.delta),0)::integer FROM club_credit_ledger l WHERE l.tenant_id=a.tenant_id AND l.allocation_id=a.id) AS balance FROM club_credit_allocations a WHERE a.tenant_id=$1 AND a.subscription_id=$2 AND a.benefit_id=$3 AND (a.expires_at IS NULL OR a.expires_at>now()) ORDER BY a.expires_at NULLS LAST,a.created_at FOR UPDATE OF a`,[tenantId,subscriptionId,benefitId]);
    const chosen = alloc.rows.find(r=>r.balance>0);
    if (!chosen) throw new Error('Insufficient credits');
    await client.query(`INSERT INTO club_credit_ledger(tenant_id,allocation_id,delta,operation,operation_key,appointment_id) VALUES($1,$2,-1,'reserve',$3,$4) ON CONFLICT (tenant_id,operation_key) DO NOTHING`,[tenantId,chosen.id,key+':reserve',appointmentId]);
    return {result:'reserved' as const};
  }
  if (!ops.has('reserve')) throw new Error('No reservation');
  if (ops.has('release')) { if(action==='release') return {result:'unchanged' as const}; throw new Error('Reservation already released'); }
  const allocationId = existing.rows.find(r=>r.operation==='reserve').allocation_id;
  if(action==='consume' && !['completed','cancelled','no_show'].includes(appt.rows[0].status)) throw new Error('Appointment must be completed or closed by policy');
  if(action==='release' && !['cancelled','canceled','expired','no_show'].includes(appt.rows[0].status)) throw new Error('Appointment must be canceled, expired or marked no-show');
  // Consume is a zero-net ledger transition: release the hold, then debit consumption.
  await client.query(`INSERT INTO club_credit_ledger(tenant_id,allocation_id,delta,operation,operation_key,appointment_id) VALUES($1,$2,1,'release',$3,$4)`,[tenantId,allocationId,key+':release',appointmentId]);
  if(action==='consume') await client.query(`INSERT INTO club_credit_ledger(tenant_id,allocation_id,delta,operation,operation_key,appointment_id) VALUES($1,$2,-1,'consume',$3,$4)`,[tenantId,allocationId,key+':consume',appointmentId]);
  return {result:action==='consume'?'consumed' as const:'released' as const};
}
