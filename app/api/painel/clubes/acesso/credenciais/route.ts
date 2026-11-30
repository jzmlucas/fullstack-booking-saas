import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from '@/lib/rate-limit';

export async function GET(req: NextRequest) {
 const auth=await requireAuth(req,['owner','reception']);
 if('errorResponse' in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelRead,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
 if(!rate.allowed)return rateLimitResponse(rate);
 if(!pool)return securityHeaders(NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503}));
 const {rows}=await pool.query(`SELECT ac.id,ac.kind,ac.created_at,c.name AS customer_name,p.name AS plan_name
   FROM club_access_credentials ac
   JOIN club_subscriptions s ON s.tenant_id=ac.tenant_id AND s.id=ac.subscription_id
   JOIN customers c ON c.tenant_id=s.tenant_id AND c.id=s.customer_id
   JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
   WHERE ac.tenant_id=$1 AND ac.revoked_at IS NULL
   ORDER BY ac.created_at DESC LIMIT 100`,[auth.user.tenantId]);
 return securityHeaders(NextResponse.json({credentials:rows},{headers:{'Cache-Control':'no-store'}}));
}
