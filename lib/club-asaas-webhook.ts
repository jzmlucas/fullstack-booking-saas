import type { Pool } from 'pg';
import { findMerchantByWebhookToken } from './club-merchant-asaas';
import { isClubPaymentEvent } from './club-payment-rules';
import { settleClubPayment } from './club-payment-settlement';
import { syncClubProviderPayment, type ClubProviderPayment } from './club-payment-sync';

type IncomingEvent = { id: string; event: string; payment?: ClubProviderPayment };
export function parseClubWebhook(value: unknown): IncomingEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid webhook payload');
  const event = value as Record<string,unknown>;
  if (typeof event.id !== 'string' || !/^[\w-]{1,180}$/.test(event.id) ||
      typeof event.event !== 'string' || !/^[A-Z_]{1,120}$/.test(event.event)) throw new Error('Invalid event identity');
  const payment = event.payment;
  if (payment !== undefined && (typeof payment !== 'object' || payment === null || Array.isArray(payment))) throw new Error('Invalid payment');
  const charge = payment as Record<string,unknown> | undefined;
  const paymentId = charge?.id;
  if (paymentId !== undefined && (typeof paymentId !== 'string' || !/^[\w-]{1,150}$/.test(paymentId))) throw new Error('Invalid payment ID');
  for (const key of ['subscription','dueDate','billingType','status']) {
    if (charge?.[key] !== undefined && charge[key] !== null && typeof charge[key] !== 'string') throw new Error('Invalid payment detail');
  }
  if (charge?.value !== undefined && (typeof charge.value !== 'number' || !Number.isFinite(charge.value))) throw new Error('Invalid payment value');
  return { id:event.id, event:event.event, payment:paymentId ? {
    id:paymentId as string, subscription:charge?.subscription as string | undefined,
    dueDate:charge?.dueDate as string | undefined, value:charge?.value as number | undefined,
    billingType:charge?.billingType as string | undefined, status:charge?.status as string | undefined,
  } : undefined };
}

/** Token is resolved to a tenant by a SHA-256 fingerprint; never trust tenant IDs from request body. */
export async function processClubAsaasWebhook(pool: Pool, token: string, payload: unknown) {
  const tenantId = await findMerchantByWebhookToken(pool,token);
  if (!tenantId) return { http:401, result:'unauthorized' } as const;
  const event = parseClubWebhook(payload);
  if (!isClubPaymentEvent(event.event)) return { http:200, result:'ignored' } as const;
  if (!event.payment?.id) return { http:400, result:'missing_payment' } as const;
  // Durable inbox: duplicate notifications cannot insert duplicate rows.
  const inserted = await pool.query(`INSERT INTO club_webhook_events(tenant_id,provider,provider_event_id,event_type,payload,status)
    VALUES($1,'asaas',$2,$3,$4::jsonb,'pending') ON CONFLICT(provider,provider_event_id) DO NOTHING RETURNING id`,
    [tenantId,event.id,event.event,JSON.stringify(payload)]);
  if (!inserted.rowCount) {
    const previous=await pool.query(`SELECT tenant_id,status FROM club_webhook_events WHERE provider='asaas' AND provider_event_id=$1`,[event.id]);
    if (previous.rows[0]?.tenant_id !== tenantId) return {http:409,result:'event_conflict'} as const;
    if (previous.rows[0]?.status === 'processed') return {http:200,result:'duplicate'} as const;
  }
  try {
    if (event.payment.subscription) {
      const synced = await syncClubProviderPayment(pool,tenantId,event.payment);
      if (!synced.matched) {
        // The merchant may also receive charges unrelated to FolhaAgenda clubs.
        await pool.query(`UPDATE club_webhook_events SET status='processed',processed_at=now() WHERE tenant_id=$1 AND provider='asaas' AND provider_event_id=$2`,[tenantId,event.id]);
        return {http:200,result:'ignored'} as const;
      }
    }
    const settled=await settleClubPayment(pool,{tenantId,providerPaymentId:event.payment.id,eventId:event.id,eventType:event.event});
    if (settled.result === 'unmatched') {
      // Keep the inbox pending: checkout may still be persisting its payment ID.
      return {http:503,result:'unmatched_payment'} as const;
    }
    await pool.query(`UPDATE club_webhook_events SET status='processed',processed_at=now() WHERE tenant_id=$1 AND provider='asaas' AND provider_event_id=$2`,[tenantId,event.id]);
    return {http:200,result:settled.result} as const;
  } catch(error) {
    await pool.query(`UPDATE club_webhook_events SET status='failed' WHERE tenant_id=$1 AND provider='asaas' AND provider_event_id=$2`,[tenantId,event.id]).catch(()=>{});
    throw error;
  }
}
