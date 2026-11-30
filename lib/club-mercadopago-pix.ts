/** Merchant-owned Pix checkout. Never use the platform's Asaas credentials. */
import type {Pool} from 'pg';
import {merchantMpFetch} from './club-mercadopago-client';
import {syncClubProviderPayment} from './club-payment-sync';
import {settleClubPayment} from './club-payment-settlement';

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const keyPattern=/^[a-zA-Z0-9_-]{20,120}$/;
type MpPixPayment={id:number|string;status:string;collector_id:number|string;transaction_amount:number;point_of_interaction?:{transaction_data?:{qr_code?:string;qr_code_base64?:string;ticket_url?:string}}};
const isoDay=(d:Date)=>d.toISOString().slice(0,10);

export async function createClubMercadoPagoPix(pool:Pool,input:{tenantId:string;planId:string;customerId:string;checkoutKey:string;cpfCnpj:string}){
 if(![input.tenantId,input.planId,input.customerId].every(v=>uuid.test(v))||!keyPattern.test(input.checkoutKey))throw Error('Invalid checkout identifiers');
 if(process.env.CLUB_MP_CHECKOUT_ENABLED!=='true')throw Error('Mercado Pago checkout disabled');
 const appUrl=process.env.NEXT_PUBLIC_APP_URL; if(!appUrl || !/^https:\/\/[^/]+$/.test(appUrl.replace(/\/$/,'')))throw Error('HTTPS application URL required');
 const document=input.cpfCnpj.replace(/\D/g,'');if(!/^\d{11}$|^\d{14}$/.test(document))throw Error('CPF/CNPJ required');
 const client=await pool.connect();
 let id:string;let price:number;let email:string;let description:string;let collector:string;
 try{
  await client.query('BEGIN');
  const existing=await client.query(`SELECT id,checkout_state,provider_subscription_id FROM club_subscriptions WHERE tenant_id=$1 AND checkout_key=$2 FOR UPDATE`,[input.tenantId,input.checkoutKey]);
  if(existing.rowCount){await client.query('COMMIT');return {subscriptionId:existing.rows[0].id,state:existing.rows[0].checkout_state,reused:true,notice:'Consulte o status da cobrança existente; não gere outro pagamento.'};}
  const account=await client.query(`SELECT mp_user_id FROM club_merchant_mercadopago_accounts WHERE tenant_id=$1 AND enabled=true`,[input.tenantId]);
  if(account.rowCount!==1)throw Error('Mercado Pago merchant account not connected');collector=String(account.rows[0].mp_user_id);
  const plan=await client.query(`SELECT p.price_cents,p.name FROM club_plans p WHERE p.tenant_id=$1 AND p.id=$2 AND p.status='published' FOR SHARE`,[input.tenantId,input.planId]);
  if(plan.rowCount!==1||!Number.isInteger(Number(plan.rows[0].price_cents))||Number(plan.rows[0].price_cents)<100)throw Error('Plan unavailable');
  price=Number(plan.rows[0].price_cents);description=String(plan.rows[0].name);
  const customer=await client.query(`SELECT email FROM customers WHERE tenant_id=$1 AND id=$2`,[input.tenantId,input.customerId]);
  if(customer.rowCount!==1||typeof customer.rows[0].email!=='string'||!/^\S+@\S+\.\S+$/.test(customer.rows[0].email))throw Error('Customer email required');email=customer.rows[0].email;
  const version=await client.query(`SELECT id FROM club_plan_versions WHERE tenant_id=$1 AND plan_id=$2 ORDER BY version DESC LIMIT 1`,[input.tenantId,input.planId]);
  if(version.rowCount!==1)throw Error('Plan version missing');
  const sub=await client.query(`INSERT INTO club_subscriptions(tenant_id,plan_id,plan_version_id,customer_id,checkout_key,checkout_state,status,payment_provider) VALUES($1,$2,$3,$4,$5,'provider_pending','pending','mercadopago') RETURNING id`,[input.tenantId,input.planId,version.rows[0].id,input.customerId,input.checkoutKey]);id=sub.rows[0].id;
  await client.query(`UPDATE club_subscriptions SET provider_subscription_id=$3 WHERE tenant_id=$1 AND id=$2`,[input.tenantId,id,id]);
  await client.query(`INSERT INTO club_subscription_members(tenant_id,subscription_id,customer_id,role) VALUES($1,$2,$3,'holder')`,[input.tenantId,id,input.customerId]);
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}
 // Idempotency key is stable for this subscription, even after a network timeout.
 const payment=await merchantMpFetch<MpPixPayment>(pool,input.tenantId,'POST','/v1/payments',{
  transaction_amount:price!/100,description:description!,payment_method_id:'pix',
  payer:{email:email!,identification:{type:document.length===11?'CPF':'CNPJ',number:document}},
  external_reference:id!,notification_url:`${appUrl.replace(/\/$/,'')}/api/webhooks/clubes/mercadopago`
 },`club-pix-${id!}`);
 if(!/^\d+$/.test(String(payment.id))||String(payment.collector_id)!==collector!||Math.round(Number(payment.transaction_amount)*100)!==price!)throw Error('Mercado Pago returned inconsistent payment');
 const day=isoDay(new Date());
 await syncClubProviderPayment(pool,input.tenantId,{id:String(payment.id),subscription:id!,dueDate:day,value:price!/100,billingType:'PIX',status:payment.status},'mercadopago');
 await pool.query(`UPDATE club_subscriptions SET checkout_state='ready',updated_at=now() WHERE tenant_id=$1 AND id=$2 AND checkout_state='provider_pending'`,[input.tenantId,id]);
 if(payment.status==='approved')await settleClubPayment(pool,{tenantId:input.tenantId,provider:'mercadopago',providerPaymentId:String(payment.id),eventId:`mp-pix-${payment.id}-approved`,eventType:'PAYMENT_CONFIRMED'});
 const data=payment.point_of_interaction?.transaction_data;
 return {subscriptionId:id!,state:'ready',reused:false,paymentId:String(payment.id),paymentStatus:payment.status,qrCode:data?.qr_code??null,qrCodeBase64:data?.qr_code_base64??null,ticketUrl:data?.ticket_url??null};
}
