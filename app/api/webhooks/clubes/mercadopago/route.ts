import { enforceRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { verifyClubMpSignature } from '@/lib/club-mercadopago-webhook-signature';
import { merchantMpFetch } from '@/lib/club-mercadopago-client';
import { settleClubPayment } from '@/lib/club-payment-settlement';

export const runtime = 'nodejs';
const reply = (body: unknown, status: number) => NextResponse.json(body, {status, headers:{'Cache-Control':'no-store'}});
type MpPayment = {id?:number|string; status?:string; transaction_amount?:number; collector_id?:number|string; external_reference?:string};

/** Fail closed: only reconcile payments already registered for a tenant.
 * Never infer tenant identity from untrusted webhook payloads. */
export async function POST(req: NextRequest) {
  const rate = await enforceRateLimit(req, RATE_LIMITS.webhook);
  if (!rate.allowed) return rateLimitResponse(rate);
  const secret = process.env.CLUB_MP_WEBHOOK_SECRET;
  if (!secret || !pool) return reply({error:'Unavailable'},503);
  const raw = await req.text();
  if (Buffer.byteLength(raw,'utf8') > 65536) return reply({error:'Too large'},413);
  let body: unknown;
  try {body = JSON.parse(raw);} catch {return reply({error:'Invalid JSON'},400);}
  const payload = body as {type?:unknown; data?:{id?:unknown}};
  const queryId = req.nextUrl.searchParams.get('data.id') || req.nextUrl.searchParams.get('id');
  const bodyId = payload?.data?.id;
  const id = queryId || (typeof bodyId === 'string' || typeof bodyId === 'number' ? String(bodyId) : null);
  if (!verifyClubMpSignature({signature:req.headers.get('x-signature'),requestId:req.headers.get('x-request-id'),dataId:id,secret})) return reply({error:'Unauthorized'},401);
  if (queryId && bodyId != null && String(bodyId) !== queryId) return reply({error:'Conflicting payment ID'},400);
  if (payload?.type !== 'payment') return reply({result:'ignored'},200);
  if (!id || !/^[1-9][0-9]{0,24}$/.test(id)) return reply({error:'Invalid payment ID'},400);
  try {
    const owners = await pool.query<{tenant_id:string}>(`SELECT tenant_id FROM club_merchant_mercadopago_accounts WHERE enabled=true`);
    let payment:MpPayment|undefined, match:{tenant_id:string;mp_user_id:string;amount_cents:number;provider_subscription_id:string}|undefined;
    for (const owner of owners.rows) {
      const candidate: MpPayment | undefined = await merchantMpFetch<MpPayment>(pool,owner.tenant_id,'GET',`/v1/payments/${id}`).catch(() => undefined);
      if (!candidate || String(candidate.id)!==id || !candidate.external_reference) continue;
      const mapped=await pool.query<{tenant_id:string;mp_user_id:string;amount_cents:number;provider_subscription_id:string}>(`SELECT s.tenant_id,a.mp_user_id,p.price_cents AS amount_cents,s.provider_subscription_id FROM club_subscriptions s JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id JOIN club_merchant_mercadopago_accounts a ON a.tenant_id=s.tenant_id AND a.enabled=true WHERE s.tenant_id=$1 AND s.id=$2 AND s.payment_provider='mercadopago' LIMIT 2`,[owner.tenant_id,candidate.external_reference]);
      if (mapped.rowCount===1) { payment=candidate; match=mapped.rows[0]; break; }
    }
    if (!payment || !match) return reply({result:'unmatched'},200);
    if (String(payment.collector_id) !== String(match.mp_user_id) || !Number.isFinite(payment.transaction_amount) || Math.round(Number(payment.transaction_amount)*100) !== Number(match.amount_cents)) {
      return reply({error:'Payment verification failed'},409);
    }
    const dueDate=new Date().toISOString().slice(0,10);
    const synced=await (await import('@/lib/club-payment-sync')).syncClubProviderPayment(pool,match.tenant_id,{id,subscription:match.provider_subscription_id || String(payment.external_reference),dueDate,value:Number(payment.transaction_amount),billingType:'CREDIT_CARD',status:payment.status},'mercadopago');
    if (!synced.matched) return reply({result:'unmatched'},200);
    const eventType = payment.status === 'approved' ? 'PAYMENT_CONFIRMED' :
      payment.status === 'refunded' || payment.status === 'charged_back' ? 'PAYMENT_REFUNDED' :
      payment.status === 'cancelled' || payment.status === 'rejected' ? 'PAYMENT_DELETED' : null;
    if (!eventType) return reply({result:'pending'},200);
    const result = await settleClubPayment(pool,{tenantId:match.tenant_id,provider:'mercadopago',providerPaymentId:id,eventId:`mp-payment-${id}-${payment.status}`,eventType});
    return reply(result,200);
  } catch (error) {
    console.error('[club-mp-webhook]',error instanceof Error ? error.name : 'unknown');
    return reply({error:'Retry later'},503);
  }
}
