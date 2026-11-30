import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { clubPortalIdentity } from '@/lib/club-portal';
import { merchantAsaasFetch } from '@/lib/club-merchant-asaas';
import { syncClubProviderPayment, type ClubProviderPayment } from '@/lib/club-payment-sync';
import { settleClubPayment } from '@/lib/club-payment-settlement';
import { securityHeaders } from '@/lib/security';
import { z } from 'zod';

const reply=(body:unknown,status=200)=>securityHeaders(NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}}));
export async function GET(req:NextRequest){
 if(!pool)return reply({error:'Serviço indisponível'},503);
 const subscriptionId=req.nextUrl.searchParams.get('assinatura')||'';
 if(!z.string().uuid().safeParse(subscriptionId).success)return reply({error:'Assinatura inválida'},400);
 const tenant=await pool.query('SELECT tenant_id FROM club_subscriptions WHERE id=$1',[subscriptionId]);
 if(!tenant.rows[0])return reply({error:'Assinatura não encontrada'},404);
 const identity=await clubPortalIdentity(req,tenant.rows[0].tenant_id);
 if(!identity)return reply({error:'Entre novamente para ver o pagamento.'},401);
 const {rows}=await pool.query(`SELECT asaas_subscription_id,status FROM club_subscriptions
  WHERE tenant_id=$1 AND customer_id=$2 AND id=$3`,[identity.tenantId,identity.customerId,subscriptionId]);
 const subscription=rows[0];
 if(!subscription)return reply({error:'Assinatura não encontrada'},404);
 if(!subscription.asaas_subscription_id)return reply({error:'A cobrança ainda está sendo preparada.'},409);
 try{
  const payments=await merchantAsaasFetch<{data?:Array<ClubProviderPayment>}>(pool,identity.tenantId,'GET',`/subscriptions/${encodeURIComponent(subscription.asaas_subscription_id)}/payments?limit=20`);
  for (const original of payments.data || []) {
    const charge={...original,subscription:subscription.asaas_subscription_id};
    const synced=await syncClubProviderPayment(pool,identity.tenantId,charge);
    if (synced.matched && charge.id && ['CONFIRMED','RECEIVED'].includes(charge.status || '')) {
      await settleClubPayment(pool,{tenantId:identity.tenantId,providerPaymentId:charge.id,eventId:`club-payment-lookup-${charge.id}`,eventType:charge.status==='RECEIVED'?'PAYMENT_RECEIVED':'PAYMENT_CONFIRMED'});
    }
  }
  const charge=(payments.data || []).filter(item=>item.status==='PENDING' || item.status==='OVERDUE')
    .sort((a,b)=>(a.dueDate || '').localeCompare(b.dueDate || ''))[0];
  const candidate=charge?.invoiceUrl||charge?.bankSlipUrl;
  if (!candidate && (payments.data || []).some(item=>item.status==='CONFIRMED' || item.status==='RECEIVED'))
    return reply({paymentConfirmed:true});
  if(!candidate)return reply({error:'A página de pagamento ainda não está disponível.'},404);
  const url=new URL(candidate);
  if(url.protocol!=='https:' || !(url.hostname==='asaas.com'||url.hostname.endsWith('.asaas.com')))return reply({error:'Página de pagamento indisponível.'},502);
  return reply({paymentUrl:url.toString()});
 }catch{return reply({error:'Não foi possível consultar a cobrança agora.'},502)}
}
