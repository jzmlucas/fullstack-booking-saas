import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { changeClubCredit } from '@/lib/club-credits';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from '@/lib/rate-limit';

const input = z.object({
  subscriptionId: z.string().uuid(), benefitId: z.string().uuid(),
  appointmentId: z.string().uuid(), action: z.enum(['reserve','release','consume']),
}).strict();
const reply=(body:unknown,status=200)=>securityHeaders(NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}}));

export async function GET(req:NextRequest) {
  const auth=await requireAuth(req,['owner','reception','staff']);
  if('errorResponse' in auth)return auth.errorResponse;
  const limit=await enforceRateLimit(req,RATE_LIMITS.panelRead,
    rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
  if(!limit.allowed)return rateLimitResponse(limit);
  if(!pool)return reply({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
  try {
    const [subscriptions,benefits,appointments]=await Promise.all([
      pool.query(`SELECT s.id,s.status,c.name AS customer_name,p.name AS plan_name
        FROM club_subscriptions s JOIN customers c ON c.tenant_id=s.tenant_id AND c.id=s.customer_id
        JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
        WHERE s.tenant_id=$1 ORDER BY s.created_at DESC LIMIT 100`,[auth.user.tenantId]),
      pool.query(`SELECT b.id,b.plan_id,p.name AS plan_name,b.service_id,v.name AS service_name,b.credits
        FROM club_plan_benefits b JOIN club_plans p ON p.tenant_id=b.tenant_id AND p.id=b.plan_id
        LEFT JOIN services v ON v.tenant_id=b.tenant_id AND v.id=b.service_id
        WHERE b.tenant_id=$1 AND b.benefit_type='credits' ORDER BY p.name,v.name LIMIT 200`,[auth.user.tenantId]),
      pool.query(`SELECT id,start_at,service_name,customer_id,status FROM appointments
        WHERE tenant_id=$1 ORDER BY start_at DESC LIMIT 100`,[auth.user.tenantId]),
    ]);
    return reply({subscriptions:subscriptions.rows,benefits:benefits.rows,appointments:appointments.rows});
  } catch {
    return reply({error:'Não foi possível carregar dados de créditos'},500);
  }
}

/** Staff-only manual orchestration endpoint. Booking engine hooks are a separate integration. */
export async function POST(req:NextRequest) {
  const auth=await requireAuth(req,['owner','reception','staff']);
  if('errorResponse' in auth)return auth.errorResponse;
  const limit=await enforceRateLimit(req,RATE_LIMITS.panelCreate,
    rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
  if(!limit.allowed)return rateLimitResponse(limit);
  const parsed=input.safeParse(await req.json().catch(()=>null));
  if(!parsed.success)return reply({error:'Dados inválidos',details:parsed.error.flatten()},400);
  if(!pool)return reply({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
  try {
    const result=await changeClubCredit(pool,{
      tenantId:auth.user.tenantId, subscriptionId:parsed.data.subscriptionId,
      benefitId:parsed.data.benefitId, appointmentId:parsed.data.appointmentId,
    },parsed.data.action);
    return reply(result);
  } catch(err) {
    const message=err instanceof Error?err.message:'Falha ao movimentar créditos';
    const known=['Subscription not found','Appointment not found','Customer not authorized for club benefits',
      'Benefit does not cover appointment','Insufficient credits','Subscription inactive',
      'Appointment not reservable','No reservation','Credit already consumed',
      'Reservation already released','Appointment must be completed',
      'Appointment must be canceled, expired or marked no-show'];
    if(known.includes(message))return reply({error:message},409);
    return reply({error:'Falha ao movimentar créditos'},500);
  }
}
