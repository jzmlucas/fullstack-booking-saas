import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from '@/lib/rate-limit';

const respond = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status }));

/** Administrative read-only subscriber listing. Never exposes provider credentials. */
export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['owner', 'reception', 'staff']);
  if ('errorResponse' in auth) return auth.errorResponse;
  const tenantId = auth.user.tenantId;
  const rate = await enforceRateLimit(req, RATE_LIMITS.panelRead,
    rateLimitDimensions(req, { type: 'user', value: auth.user.id }, { type: 'tenant', value: tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return respond({ error: 'Serviço temporariamente indisponível. Tente novamente em instantes.' }, 503);
  const rawPage = Number(req.nextUrl.searchParams.get('page') ?? '1');
  if (!Number.isSafeInteger(rawPage) || rawPage < 1 || rawPage > 100000) return respond({ error: 'Página inválida' }, 400);
  const rawStatus = req.nextUrl.searchParams.get('status') ?? '';
  const allowed = ['pending', 'active', 'grace', 'suspended', 'cancel_at_period_end', 'canceled', 'expired'];
  if (rawStatus && !allowed.includes(rawStatus)) return respond({ error: 'Escolha uma situação válida.' }, 400);
  const rawPlan = req.nextUrl.searchParams.get('planId');
  if (rawPlan && !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(rawPlan)) return respond({ error: 'Plano inválido' }, 400);
  const q = (req.nextUrl.searchParams.get('q') || '').trim();
  if (q.length > 100) return respond({ error: 'Busca muito longa' }, 400);
  try {
    const result = await pool.query(`
      SELECT s.id, s.status, s.created_at, s.period_start, s.period_end,
             s.grace_ends_at, s.cancel_at_period_end,
             c.id AS customer_id, c.name AS customer_name,
             EXISTS(SELECT 1 FROM club_customer_accounts a WHERE a.whatsapp=c.phone) AS portal_account_available,
             EXISTS(SELECT 1 FROM club_customer_tenant_links l WHERE l.tenant_id=s.tenant_id AND l.customer_id=s.customer_id) AS portal_account_linked,
             p.id AS plan_id, p.name AS plan_name, p.price_cents, p.cycle_months,
             (SELECT count(*)::int FROM club_subscription_members m
               WHERE m.tenant_id=s.tenant_id AND m.subscription_id=s.id) AS member_count,
             (SELECT count(*)::int FROM club_payments pay
               JOIN club_billing_cycles cy ON cy.tenant_id=pay.tenant_id AND cy.id=pay.billing_cycle_id
               WHERE cy.tenant_id=s.tenant_id AND cy.subscription_id=s.id AND pay.status='confirmed') AS paid_cycles
        FROM club_subscriptions s
        JOIN customers c ON c.tenant_id=s.tenant_id AND c.id=s.customer_id
        JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
       WHERE s.tenant_id=$1 AND ($2::text='' OR s.status=$2)
         AND ($3::uuid IS NULL OR s.plan_id=$3::uuid)
         AND ($5::text='' OR c.name ILIKE '%' || $5 || '%' OR c.email ILIKE '%' || $5 || '%' OR p.name ILIKE '%' || $5 || '%')
       ORDER BY s.created_at DESC, s.id DESC
       LIMIT 26 OFFSET $4`, [tenantId, rawStatus, rawPlan ?? null, (rawPage-1)*25, q]);
    return respond({ subscribers: result.rows.slice(0,25), page: rawPage, hasMore: result.rows.length>25,
      canLinkPortalAccount: ['owner','reception'].includes(auth.user.role) });
  } catch {
    return respond({ error: 'Não foi possível carregar os assinantes' }, 500);
  }
}
