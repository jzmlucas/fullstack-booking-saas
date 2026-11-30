import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";
import { CLUB_CATEGORIES } from "@/lib/club-categories";

// Apenas planos publicados. Nenhum dado de assinantes, credenciais ou rascunhos é retornado.
export async function GET(req: NextRequest) {
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço indisponível." }, { status: 503 }));
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  const category = req.nextUrl.searchParams.get("category") || "";
  const pageRaw = req.nextUrl.searchParams.get("page") || "1";
  if (q.length > 100 || (category && !CLUB_CATEGORIES.includes(category as typeof CLUB_CATEGORIES[number])) || !/^[1-9]\d{0,3}$/.test(pageRaw)) {
    return securityHeaders(NextResponse.json({ error: "Filtros inválidos." }, { status: 400 }));
  }
  const page = Number(pageRaw), limit = 12;
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  try {
    const { rows } = await pool.query(`WITH matched AS (
      SELECT t.id, t.slug, t.name, t.address_postal_code, t.address_street, t.address_number, t.address_complement, t.address_neighborhood, t.address_city, t.address_state, t.address_latitude, t.address_longitude,
        CASE WHEN $2 <> '' THEN $2 ELSE MIN(p.category) END AS category,
        ARRAY_AGG(DISTINCT p.category ORDER BY p.category) AS categories,
        (COUNT(*) FILTER (WHERE $2 = '' OR p.category = $2))::int AS plan_count,
        (MIN(p.price_cents) FILTER (WHERE $2 = '' OR p.category = $2))::int AS starting_price_cents,
        CASE WHEN COALESCE((SELECT pref.preferred_provider FROM club_merchant_payment_preferences pref WHERE pref.tenant_id=t.id), 'asaas') = 'mercadopago'
          THEN ($6::boolean AND EXISTS (SELECT 1 FROM club_merchant_mercadopago_accounts mp WHERE mp.tenant_id=t.id AND mp.enabled=true))
          ELSE EXISTS (SELECT 1 FROM club_merchant_payment_accounts asaas WHERE asaas.tenant_id=t.id AND asaas.enabled=true AND asaas.verified_at IS NOT NULL)
        END AS payments_enabled
      FROM tenants t JOIN club_plans p ON p.tenant_id=t.id AND p.status='published'
      WHERE ($1 = '' OR t.name ILIKE $4 ESCAPE chr(92) OR p.name ILIKE $4 ESCAPE chr(92))
      GROUP BY t.id,t.slug,t.name,t.address_postal_code,t.address_street,t.address_number,t.address_complement,t.address_neighborhood,t.address_city,t.address_state,t.address_latitude,t.address_longitude
      HAVING ($2 = '' OR BOOL_OR(p.category = $2))
    ) SELECT slug,name,category,plan_count,starting_price_cents,
      address_postal_code,address_street,address_number,address_complement,address_neighborhood,address_city,address_state,address_latitude,address_longitude,
      categories,payments_enabled,(SELECT COUNT(*)::int FROM matched) AS total
      FROM matched ORDER BY name,category LIMIT $3 OFFSET $5`,
      [q,category,limit,pattern,(page-1)*limit,process.env.CLUB_MP_CHECKOUT_ENABLED === "true"]);
    return securityHeaders(NextResponse.json({ establishments: rows, total: rows[0]?.total ?? 0, page, pageSize: limit }, { headers: { "Cache-Control": "no-store" } }));
  } catch {
    return securityHeaders(NextResponse.json({ error: "Não foi possível buscar clubes." }, { status: 500 }));
  }
}
