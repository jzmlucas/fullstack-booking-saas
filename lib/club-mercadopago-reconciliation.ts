/** Polling backstop for delayed, duplicated, and out-of-order Mercado Pago notifications. */
import type { Pool } from 'pg';
import { merchantMpFetch } from './club-mercadopago-client';
import { syncClubProviderPayment } from './club-payment-sync';
import { settleClubPayment } from './club-payment-settlement';

type MpPayment={id?:string|number;status?:string;transaction_amount?:number;external_reference?:string};
type MpSearch={results?:MpPayment[]};
type MpPreapproval={status?:string;collector_id?:string|number};

export async function reconcileMercadoPagoClubPayments(pool: Pool) {
  if (process.env.CLUB_MP_CHECKOUT_ENABLED !== 'true') return {checked:0,updated:0};
  const subscriptions=await pool.query<{tenant_id:string;id:string;provider_subscription_id:string;payment_provider:string}>(`SELECT tenant_id,id,provider_subscription_id,payment_provider FROM club_subscriptions WHERE payment_provider='mercadopago' AND provider_subscription_id IS NOT NULL AND status IN ('pending','active','cancel_at_period_end') ORDER BY updated_at ASC LIMIT 200`);
  let updated=0;
  for (const sub of subscriptions.rows) {
    try {
      const preapproval=await merchantMpFetch<MpPreapproval>(pool,sub.tenant_id,'GET',`/preapproval/${encodeURIComponent(sub.provider_subscription_id)}`).catch(()=>undefined);
      if (preapproval?.status==='cancelled') await pool.query(`UPDATE club_subscriptions SET status='canceled',updated_at=now() WHERE tenant_id=$1 AND id=$2 AND status NOT IN ('canceled','expired')`,[sub.tenant_id,sub.id]);
      const response=await merchantMpFetch<MpSearch>(pool,sub.tenant_id,'GET',`/v1/payments/search?external_reference=${encodeURIComponent(sub.id)}&limit=100`);
      for (const payment of response.results || []) {
        const id=String(payment.id||''); const amount=Number(payment.transaction_amount);
        if (!/^\d+$/.test(id) || !Number.isFinite(amount)) continue;
        const dueDate=new Date().toISOString().slice(0,10);
        const synced=await syncClubProviderPayment(pool,sub.tenant_id,{id,subscription:sub.provider_subscription_id,dueDate,value:amount,billingType:'CREDIT_CARD',status:payment.status},'mercadopago');
        if (!synced.matched) continue;
        const eventType=payment.status==='approved'?'PAYMENT_CONFIRMED':payment.status==='refunded'||payment.status==='charged_back'?'PAYMENT_REFUNDED':payment.status==='cancelled'||payment.status==='rejected'?'PAYMENT_DELETED':null;
        if (eventType) { await settleClubPayment(pool,{tenantId:sub.tenant_id,provider:'mercadopago',providerPaymentId:id,eventId:`mp-reconcile-${id}-${payment.status}`,eventType}); updated++; }
      }
    } catch (error) { console.error('[club-mp-reconcile]',error instanceof Error?error.name:'unknown'); }
  }
  return {checked:subscriptions.rowCount||0,updated};
}
