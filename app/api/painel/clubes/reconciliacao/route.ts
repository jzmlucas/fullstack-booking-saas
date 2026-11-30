import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { inspectClubReconciliation } from '@/lib/club-reconciliation';

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  const limit = await enforceRateLimit(req, RATE_LIMITS.panelRead, rateLimitDimensions(req,
    { type: 'user', value: auth.user.id }, { type: 'tenant', value: auth.user.tenantId }));
  if (!limit.allowed) return rateLimitResponse(limit);
  if (!pool) return securityHeaders(NextResponse.json({ error: 'Serviço temporariamente indisponível. Tente novamente em instantes.' }, { status: 503 }));
  const rawLimit = req.nextUrl.searchParams.get('limit');
  const rawHours = req.nextUrl.searchParams.get('staleHours');
  const validInteger = (v: string | null, min: number, max: number) => v === null || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max);
  if (!validInteger(rawLimit, 1, 100) || !validInteger(rawHours, 1, 720))
    return securityHeaders(NextResponse.json({ error: 'Parâmetros inválidos' }, { status: 400 }));
  try {
    const report = await inspectClubReconciliation(pool, auth.user.tenantId,
      { limit: rawLimit ? Number(rawLimit) : undefined, staleHours: rawHours ? Number(rawHours) : undefined });
    const response = securityHeaders(NextResponse.json(report));
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch {
    return securityHeaders(NextResponse.json({ error: 'Falha ao consultar reconciliação' }, { status: 500 }));
  }
}
