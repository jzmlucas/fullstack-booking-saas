import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { auditClubIntegrity } from '@/lib/club-integrity-audit';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(req, RATE_LIMITS.panelRead,
    rateLimitDimensions(req, {type:'user',value:auth.user.id}, {type:'tenant',value:auth.user.tenantId}));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'}, {status:503}));
  const raw = req.nextUrl.searchParams.get('limit') ?? '50';
  if (!/^\d+$/.test(raw) || Number(raw)<1 || Number(raw)>100)
    return securityHeaders(NextResponse.json({error:'Limite inválido'}, {status:400}));
  try {
    const result = await auditClubIntegrity(pool,auth.user.tenantId,Number(raw));
    const response = securityHeaders(NextResponse.json(result));
    response.headers.set('Cache-Control','no-store');
    return response;
  } catch {
    return securityHeaders(NextResponse.json({error:'Falha na auditoria de integridade'}, {status:500}));
  }
}
