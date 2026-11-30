import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { createClubCheckout } from '@/lib/club-checkout';
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from '@/lib/rate-limit';
import { securityHeaders } from '@/lib/security';
import { getClubPaymentReadiness } from '@/lib/club-payment-readiness';

const schema = z.object({
  planId:z.string().uuid(),
  customerId:z.string().uuid(),
  billingType:z.enum(['PIX','BOLETO']),
  checkoutKey:z.string().regex(/^[A-Za-z0-9_-]{20,120}$/),
  cpfCnpj:z.string().regex(/^[\d.\-/ ]{11,20}$/),
  termsAccepted:z.literal(true),
}).strict();
const reply=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status}));

/** Administrative assisted checkout only. Public checkout requires customer authentication
 * and independent authorization; never expose this endpoint to unauthenticated visitors.
 * This endpoint does not collect or store card details.
 */
export async function POST(req:NextRequest){
  const auth=await requireAuth(req,['owner','reception']);
  if('errorResponse' in auth)return auth.errorResponse;
  const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,
    rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
  if(!rate.allowed)return rateLimitResponse(rate);
  if(!pool)return reply({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
  const parsed=schema.safeParse(await req.json().catch(()=>null));
  if(!parsed.success)return reply({error:'Dados inválidos',details:parsed.error.flatten()},400);
  const paymentReadiness=await getClubPaymentReadiness(pool,auth.user.tenantId);
  if(!paymentReadiness.enabled)return reply({error:'Cobrança não configurada. O clube pode ficar publicado e visível, mas não é possível criar assinaturas ou pagamentos até conectar uma conta.'},409);
  try {
    const {planId,customerId,billingType,checkoutKey,cpfCnpj}=parsed.data;
    const result=await createClubCheckout(pool,{tenantId:auth.user.tenantId,planId,customerId,billingType,checkoutKey,cpfCnpj});
    return reply({checkout:result,notice:'Assinatura aguardando confirmação financeira; não libera benefícios automaticamente.'},result.reused?200:201);
  }catch(e){
    // Provider failures may leave a pending record: never retry with a different key blindly.
    console.error('[club-checkout] failed',e instanceof Error?e.name:'unknown');
    return reply({error:'Não foi possível iniciar a contratação. Consulte o status antes de tentar novamente com outra chave.'},502);
  }
}
