import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { clubPortalIdentity } from '@/lib/club-portal';
import { securityHeaders } from '@/lib/security';

/** Returns only the authenticated holder's credit benefits. The booking transaction
 * independently validates service, membership, expiration and available balance. */
export async function GET(req: NextRequest) {
  if (!pool) return securityHeaders(NextResponse.json({error:'Serviço indisponível'}, {status:503}));
  const slug=req.nextUrl.searchParams.get('slug')||'';
  const tenant=slug ? await pool.query('SELECT id FROM tenants WHERE slug=$1',[slug]) : null;
  const identity = await clubPortalIdentity(req,tenant?.rows[0]?.id);
  if (!identity || slug && identity.tenantId!==tenant?.rows[0]?.id) return securityHeaders(NextResponse.json({error:'Não autenticado'}, {status:401}));
  const result = await pool.query(`
    SELECT s.id AS subscription_id, p.name AS plan_name,
           b.id AS benefit_id, b.service_id, b.credits,
           COALESCE((SELECT SUM(l.delta)::int
             FROM club_credit_allocations a
             JOIN club_credit_ledger l ON l.tenant_id=a.tenant_id AND l.allocation_id=a.id
             WHERE a.tenant_id=s.tenant_id AND a.subscription_id=s.id
               AND a.benefit_id=b.id AND (a.expires_at IS NULL OR a.expires_at>NOW())),0) AS balance
    FROM club_subscriptions s
    JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
    JOIN club_plan_benefits b ON b.tenant_id=p.tenant_id AND b.plan_id=p.id
    WHERE s.tenant_id=$1 AND s.customer_id=$2
      AND s.status IN ('active','cancel_at_period_end')
      AND (s.period_end IS NULL OR s.period_end>NOW())
      AND b.benefit_type='credits'
    ORDER BY p.name,b.id LIMIT 100`, [identity.tenantId,identity.customerId]);
  return securityHeaders(NextResponse.json({benefits:result.rows}, {headers:{'Cache-Control':'no-store'}}));
}
