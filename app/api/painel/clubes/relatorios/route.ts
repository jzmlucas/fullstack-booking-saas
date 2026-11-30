import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';

const respond = (data: unknown, status = 200) => securityHeaders(NextResponse.json(data, { status }));
const integer = (value: unknown) => Number(value || 0);

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req, ['owner']);
  if ('errorResponse' in auth) return auth.errorResponse;
  const limit = await enforceRateLimit(req, RATE_LIMITS.panelRead, rateLimitDimensions(req,
    { type: 'user', value: auth.user.id }, { type: 'tenant', value: auth.user.tenantId }));
  if (!limit.allowed) return rateLimitResponse(limit);
  if (!pool) return respond({ error: 'Serviço temporariamente indisponível. Tente novamente em instantes.' }, 503);
  const tenantId = auth.user.tenantId;
  const start = req.nextUrl.searchParams.get('start');
  const end = req.nextUrl.searchParams.get('end');
  const format = req.nextUrl.searchParams.get('format');
  const validDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
  if (!validDate(start) || !validDate(end) || start! > end!) return respond({ error: 'Informe start e end em YYYY-MM-DD, em ordem cronológica' }, 400);
  const from = new Date(start + 'T00:00:00.000Z');
  const until = new Date(end + 'T00:00:00.000Z'); until.setUTCDate(until.getUTCDate() + 1);
  if (until.getTime() - from.getTime() > 366 * 86400000) return respond({ error: 'Intervalo máximo: 365 dias' }, 400);
  if (format && format !== 'csv') return respond({ error: 'Formato não suportado' }, 400);
  try {
    const [subscriptions, payments, credits, checkins, daily] = await Promise.all([
      pool.query(`SELECT count(*)::int AS total,
        count(*) FILTER (WHERE status IN ('active','cancel_at_period_end'))::int AS active,
        count(*) FILTER (WHERE status='grace')::int AS grace,
        count(*) FILTER (WHERE status='suspended')::int AS suspended
        FROM club_subscriptions WHERE tenant_id=$1`, [tenantId]),
      pool.query(`SELECT count(*) FILTER (WHERE status='confirmed')::int AS confirmed_count,
        COALESCE(sum(amount_cents) FILTER (WHERE status='confirmed'),0)::bigint AS confirmed_cents,
        COALESCE(sum(amount_cents) FILTER (WHERE status='overdue'),0)::bigint AS overdue_cents,
        COALESCE(sum(amount_cents) FILTER (WHERE status='refunded'),0)::bigint AS refunded_cents
        FROM club_payments WHERE tenant_id=$1 AND created_at >= $2 AND created_at < $3`, [tenantId,from,until]),
      pool.query(`SELECT count(*) FILTER (WHERE operation='reserve')::int AS reserved,
        count(*) FILTER (WHERE operation='consume')::int AS consumed,
        count(*) FILTER (WHERE operation='release')::int AS released
        FROM club_credit_ledger WHERE tenant_id=$1 AND created_at >= $2 AND created_at < $3`, [tenantId,from,until]),
      pool.query(`SELECT count(*) FILTER (WHERE status='accepted')::int AS accepted,
        count(*) FILTER (WHERE status='denied')::int AS denied
        FROM club_checkins WHERE tenant_id=$1 AND created_at >= $2 AND created_at < $3`, [tenantId,from,until]),
      pool.query(`SELECT to_char(date_trunc('day',created_at AT TIME ZONE 'UTC'),'YYYY-MM-DD') AS day,
        count(*) FILTER (WHERE status='confirmed')::int AS confirmed_count,
        COALESCE(sum(amount_cents) FILTER (WHERE status='confirmed'),0)::bigint AS confirmed_cents,
        COALESCE(sum(amount_cents) FILTER (WHERE status='overdue'),0)::bigint AS overdue_cents
        FROM club_payments WHERE tenant_id=$1 AND created_at >= $2 AND created_at < $3
        GROUP BY 1 ORDER BY 1`, [tenantId,from,until])
    ]);
    const totals = { subscriptions: subscriptions.rows[0], payments: payments.rows[0], credits: credits.rows[0], checkins: checkins.rows[0] };
    const rows = daily.rows.map(r => ({ day:r.day, confirmed_count:integer(r.confirmed_count), confirmed_cents:integer(r.confirmed_cents), overdue_cents:integer(r.overdue_cents) }));
    if (format === 'csv') {
      const csv = '\uFEFF' + ['data;pagamentos_confirmados;valor_confirmado_centavos;valor_vencido_centavos', ...rows.map(r => `${r.day};${r.confirmed_count};${r.confirmed_cents};${r.overdue_cents}`)].join('\r\n');
      return securityHeaders(new NextResponse(csv, { headers: { 'Content-Type':'text/csv; charset=utf-8', 'Content-Disposition':'attachment; filename="clubes-relatorio.csv"', 'Cache-Control':'no-store' } }));
    }
    return respond({ period:{ start,end }, totals, daily:rows, note:'Valores baseados no estado atual dos pagamentos e em sua data de criação, não em liquidação bancária.' });
  } catch {
    return respond({ error:'Não foi possível gerar o relatório' },500);
  }
}
