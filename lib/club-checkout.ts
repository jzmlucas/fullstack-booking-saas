/** Club checkout: merchant-scoped, idempotent locally; payment activation is webhook-only.
 * This service is NOT an unauthenticated public endpoint. Caller must authenticate the
 * customer, verify their consent, rate limit, and supply a server-derived tenantId.
 */
import type { Pool } from 'pg';
import { merchantAsaasFetch } from './club-merchant-asaas';
import { syncClubProviderPayment, type ClubProviderPayment } from './club-payment-sync';
import { settleClubPayment } from './club-payment-settlement';

type BillingType = 'PIX' | 'BOLETO';
export type CheckoutInput = {tenantId:string;planId:string;customerId:string;billingType:BillingType;checkoutKey:string;cpfCnpj:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function assert(ok: unknown, msg: string): asserts ok {
  if (!ok) {
    throw new Error(msg);
  }
};
const nextDate=(months:number)=>{const d=new Date();const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);const end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,end));return d.toISOString().slice(0,10)};
export const asaasCycle=(months:number)=>({1:'MONTHLY',3:'QUARTERLY',6:'SEMIANNUALLY',12:'YEARLY'} as Record<number,string>)[months];
export async function createClubCheckout(pool:Pool,input:CheckoutInput) {
  assert(uuid.test(input.tenantId)&&uuid.test(input.planId)&&uuid.test(input.customerId),'Invalid identifiers');
  assert(/^[a-zA-Z0-9_-]{20,120}$/.test(input.checkoutKey),'Invalid checkout key');
  assert(['PIX','BOLETO'].includes(input.billingType),'Invalid billing type');
  assert(/^\d{11}$|^\d{14}$/.test(input.cpfCnpj.replace(/\D/g,'')),'CPF/CNPJ required');
  // Lock tenant's plan row; only published plans are eligible. DB uniqueness
  // prevents a duplicate live subscription even across different checkout keys.
  const client=await pool.connect();let subId:string;let plan:{price_cents:number;cycle_months:number;name:string};let customer:{name:string;email:string|null;phone:string};
  try {
    await client.query('BEGIN');
    const previous=await client.query(`SELECT id,checkout_state,asaas_subscription_id FROM club_subscriptions WHERE tenant_id=$1 AND checkout_key=$2 FOR UPDATE`,[input.tenantId,input.checkoutKey]);
    if(previous.rowCount){await client.query('COMMIT');return {subscriptionId:previous.rows[0].id,state:previous.rows[0].checkout_state,providerSubscriptionId:previous.rows[0].asaas_subscription_id,reused:true};}
    const p=await client.query(`SELECT name,price_cents,cycle_months FROM club_plans WHERE tenant_id=$1 AND id=$2 AND status='published' FOR SHARE`,[input.tenantId,input.planId]);
    assert(p.rowCount===1,'Plan unavailable');plan=p.rows[0];
    const c=await client.query(`SELECT name,email,phone FROM customers WHERE tenant_id=$1 AND id=$2`,[input.tenantId,input.customerId]);
    assert(c.rowCount===1,'Customer unavailable');customer=c.rows[0];
    const v=await client.query(`SELECT id FROM club_plan_versions WHERE tenant_id=$1 AND plan_id=$2 ORDER BY version DESC LIMIT 1`,[input.tenantId,input.planId]);
    assert(v.rowCount===1,'Plan version missing');
    const s=await client.query(`INSERT INTO club_subscriptions(tenant_id,plan_id,plan_version_id,customer_id,checkout_key,checkout_state,status,billing_type)
      VALUES($1,$2,$3,$4,$5,'provider_pending','pending',$6) RETURNING id`,[input.tenantId,input.planId,v.rows[0].id,input.customerId,input.checkoutKey,input.billingType]);
    subId=s.rows[0].id;
    await client.query(`INSERT INTO club_subscription_members(tenant_id,subscription_id,customer_id,role) VALUES($1,$2,$3,'holder')`,[input.tenantId,subId,input.customerId]);
    await client.query('COMMIT');
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}finally{client.release()}
  // External calls intentionally happen outside a DB transaction. Provider
  // errors leave a pending record for reconciliation; never retry blindly.
  const digits=input.cpfCnpj.replace(/\D/g,'');
  const customerResult=await merchantAsaasFetch<{id:string}>(pool,input.tenantId,'POST','/customers',{
    name:customer!.name,email:customer!.email||undefined,mobilePhone:customer!.phone.replace(/\D/g,'').replace(/^55(?=\d{11}$)/,''),cpfCnpj:digits,
    externalReference:`club-customer:${input.tenantId}:${input.customerId}`
  },`club-customer:${input.tenantId}:${input.customerId}`);
  assert(customerResult.id,'Provider customer ID missing');
  await pool.query(`UPDATE club_subscriptions SET asaas_customer_id=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND checkout_state='provider_pending'`,[input.tenantId,subId!,customerResult.id]);
  const provider=await merchantAsaasFetch<{id:string}>(pool,input.tenantId,'POST','/subscriptions',{
    customer:customerResult.id,billingType:input.billingType,value:plan!.price_cents/100,
    cycle:asaasCycle(plan!.cycle_months),nextDueDate:nextDate(0),
    description:plan!.name,externalReference:subId!
  },`club-subscription:${input.tenantId}:${subId!}`);
  assert(provider.id,'Provider subscription ID missing');
  await pool.query(`UPDATE club_subscriptions SET asaas_subscription_id=$3,checkout_state='ready',updated_at=now()
    WHERE tenant_id=$1 AND id=$2 AND checkout_state='provider_pending'`,[input.tenantId,subId!,provider.id]);
  let paymentUrl: string | null = null;
  let charge: ClubProviderPayment | undefined;
  try {
    const payments=await merchantAsaasFetch<{data?:Array<ClubProviderPayment>}>(pool,input.tenantId,'GET',`/subscriptions/${encodeURIComponent(provider.id)}/payments?limit=1`);
    charge=payments.data?.[0] ? {...payments.data[0],subscription:provider.id} : undefined;
  } catch {
    // The portal can fetch this charge again after it appears at the provider.
  }
  if (charge) {
    const synced=await syncClubProviderPayment(pool,input.tenantId,charge);
    if (synced.matched && charge.id && ['CONFIRMED','RECEIVED'].includes(charge.status || '')) {
      await settleClubPayment(pool,{tenantId:input.tenantId,providerPaymentId:charge.id,eventId:`club-checkout-${charge.id}`,eventType:charge.status==='RECEIVED'?'PAYMENT_RECEIVED':'PAYMENT_CONFIRMED'});
    }
    const candidate=charge.invoiceUrl || charge.bankSlipUrl;
    if(candidate) {
      const url=new URL(candidate);
      if(url.protocol==='https:' && (url.hostname==='asaas.com' || url.hostname.endsWith('.asaas.com'))) paymentUrl=url.toString();
    }
  }
  return {subscriptionId:subId!,state:'ready',providerSubscriptionId:provider.id,reused:false,paymentUrl};
}
