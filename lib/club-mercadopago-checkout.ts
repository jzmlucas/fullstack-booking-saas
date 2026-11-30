/** Mercado Pago checkout owned by the establishment. Card uses Preapproval; Pix is renewed by reconciliation. */
import type { Pool } from 'pg';
import { merchantMpFetch } from './club-mercadopago-client';
import { createClubMercadoPagoPix } from './club-mercadopago-pix';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Preapproval = {id?:string; collector_id?:number|string; init_point?:string; status?:string};

export async function createClubMercadoPagoCheckout(pool: Pool, input: {tenantId:string; customerId:string; planId:string; checkoutKey:string; cpfCnpj:string; billingType:'PIX'|'CREDIT_CARD'}) {
  if (process.env.CLUB_MP_CHECKOUT_ENABLED !== 'true') throw new Error('Mercado Pago checkout disabled');
  if (input.billingType === 'PIX') return createClubMercadoPagoPix(pool,input);
  if (!uuid.test(input.tenantId) || !uuid.test(input.customerId) || !uuid.test(input.planId) || !/^[A-Za-z0-9_-]{20,120}$/.test(input.checkoutKey)) throw new Error('Invalid checkout identifiers');
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/,'');
  if (!/^https:\/\/[^/]+$/.test(appUrl)) throw new Error('HTTPS application URL required');
  const client = await pool.connect();
  let subscriptionId:string, amount:number, months:number, email:string, reason:string, collector:string;
  try {
    await client.query('BEGIN');
    const existing = await client.query(`SELECT id,checkout_state,provider_subscription_id FROM club_subscriptions WHERE tenant_id=$1 AND checkout_key=$2 FOR UPDATE`,[input.tenantId,input.checkoutKey]);
    if (existing.rowCount) { await client.query('COMMIT'); return {subscriptionId:existing.rows[0].id,state:existing.rows[0].checkout_state,reused:true}; }
    const account = await client.query(`SELECT mp_user_id FROM club_merchant_mercadopago_accounts WHERE tenant_id=$1 AND enabled=true`,[input.tenantId]);
    if (account.rowCount !== 1) throw new Error('Mercado Pago merchant account not connected'); collector=String(account.rows[0].mp_user_id);
    const plan = await client.query(`SELECT p.price_cents,p.name,p.cycle_months,v.id AS version_id FROM club_plans p JOIN LATERAL (SELECT id FROM club_plan_versions WHERE tenant_id=p.tenant_id AND plan_id=p.id ORDER BY version DESC LIMIT 1) v ON true WHERE p.tenant_id=$1 AND p.id=$2 AND p.status='published' FOR SHARE`,[input.tenantId,input.planId]);
    if (plan.rowCount !== 1) throw new Error('Plan unavailable'); amount=Number(plan.rows[0].price_cents); months=Number(plan.rows[0].cycle_months); reason=String(plan.rows[0].name);
    const customer = await client.query(`SELECT email FROM customers WHERE tenant_id=$1 AND id=$2`,[input.tenantId,input.customerId]);
    if (customer.rowCount !== 1 || !/^\S+@\S+\.\S+$/.test(String(customer.rows[0].email))) throw new Error('Customer email required'); email=String(customer.rows[0].email);
    const sub = await client.query(`INSERT INTO club_subscriptions(tenant_id,plan_id,plan_version_id,customer_id,checkout_key,checkout_state,status,payment_provider,billing_type) VALUES($1,$2,$3,$4,$5,'provider_pending','pending','mercadopago',$6) RETURNING id`,[input.tenantId,input.planId,plan.rows[0].version_id,input.customerId,input.checkoutKey,input.billingType]);
    subscriptionId=sub.rows[0].id;
    await client.query(`INSERT INTO club_subscription_members(tenant_id,subscription_id,customer_id,role) VALUES($1,$2,$3,'holder')`,[input.tenantId,subscriptionId,input.customerId]);
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK').catch(()=>{}); throw error; } finally { client.release(); }
  const preapproval = await merchantMpFetch<Preapproval>(pool,input.tenantId,'POST','/preapproval',{
    reason, external_reference:subscriptionId!, payer_email:email!, back_url:`${appUrl}/clubes/portal`, status:'pending',
    auto_recurring:{frequency:months!,frequency_type:'months',transaction_amount:amount!/100,currency_id:'BRL'}
  },`club-card-${subscriptionId!}`);
  if (!preapproval.id || String(preapproval.collector_id)!==collector! || !preapproval.init_point) throw new Error('Mercado Pago returned inconsistent subscription');
  await pool.query(`UPDATE club_subscriptions SET provider_subscription_id=$3,checkout_state='ready',updated_at=now() WHERE tenant_id=$1 AND id=$2 AND checkout_state='provider_pending'`,[input.tenantId,subscriptionId,preapproval.id]);
  return {subscriptionId:subscriptionId!,state:'ready',reused:false,paymentUrl:preapproval.init_point,providerSubscriptionId:preapproval.id};
}
