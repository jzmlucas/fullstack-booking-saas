import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { compareClubPaymentsWithAsaas } from '@/lib/club-remote-reconciliation';

export async function GET(req:NextRequest) {
  const auth=await requireAuth(req,['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  const limit=await enforceRateLimit(req,RATE_LIMITS.panelRead,rateLimitDimensions(req,
    {type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
  if (!limit.allowed) return rateLimitResponse(limit);
  if (!pool) return securityHeaders(NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503}));
  const raw=req.nextUrl.searchParams.get('limit');
  if (raw!==null && (!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>50))
    return securityHeaders(NextResponse.json({error:'limit deve estar entre 1 e 50'},{status:400}));
  try {
    const report=await compareClubPaymentsWithAsaas(pool,auth.user.tenantId,{limit:raw?Number(raw):20});
    const res=securityHeaders(NextResponse.json(report));res.headers.set('Cache-Control','no-store');return res;
  } catch {
    return securityHeaders(NextResponse.json({error:'Falha na consulta de reconciliação remota'},{status:502}));
  }
}
