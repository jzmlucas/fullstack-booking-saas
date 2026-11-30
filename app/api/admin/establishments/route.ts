import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";

export async function GET(request: NextRequest) {
  if (!isAdminAuthenticated(request)) return securityHeaders(NextResponse.json({ error: "Não autorizado." }, { status: 401 }));
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const params = new URL(request.url).searchParams;
  const query = (params.get("q") || "").trim().slice(0, 100);
  const page = Math.max(1, Math.min(10000, Number(params.get("page") || 1)));
  const limit = 25;
  if (params.get("summary") === "1") {
    const { rows } = await pool.query(`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE (promotional_access_until > now()) OR (paid_until > now()) OR (trial_ends_at > now() AND subscription_status='trialing'))::int AS active,
      count(*) FILTER (WHERE subscription_status='suspended' AND coalesce(promotional_access_until, paid_until, current_period_end, trial_ends_at) <= now())::int AS suspended,
      count(*) FILTER (WHERE coalesce(promotional_access_until, paid_until, current_period_end, trial_ends_at) > now() AND coalesce(promotional_access_until, paid_until, current_period_end, trial_ends_at) <= now() + interval '7 days')::int AS expiring
      FROM tenants WHERE coalesce(is_demo,false)=false`);
    return securityHeaders(NextResponse.json({ summary: rows[0] }, { headers: { "Cache-Control": "private, no-store" } }));
  }
  const { rows } = await pool.query(
    `SELECT id, slug, name, address_city, address_state, plan, subscription_status, created_at,
            trial_ends_at, paid_until, current_period_end, promotional_access_until
       FROM tenants
      WHERE coalesce(is_demo,false)=false AND ($1 = '' OR name ILIKE '%' || $1 || '%' OR slug ILIKE '%' || $1 || '%' OR address_city ILIKE '%' || $1 || '%')
      ORDER BY name, id LIMIT $2 OFFSET $3`,
    [query, limit + 1, (page - 1) * limit]
  );
  return securityHeaders(NextResponse.json({ establishments: rows.slice(0, limit), hasMore: rows.length > limit, page, limit }, { headers: { "Cache-Control": "private, no-store" } }));
}
