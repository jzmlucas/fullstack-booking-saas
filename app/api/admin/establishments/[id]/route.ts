import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isAdminAuthenticated } from "@/lib/admin-auth";
import { pool } from "@/lib/db";
import { parseJson } from "@/lib/api-validation";
import { securityHeaders } from "@/lib/security";
import { addMonths } from "@/lib/billing";
import { getAccessState } from "@/lib/billing-access";

const GrantSchema = z.object({ unit: z.enum(["days", "months"]), amount: z.number().int().min(1).max(365), confirmation: z.literal("CONCEDER") }).strict();
const uuidSchema = z.string().uuid();

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isAdminAuthenticated(request)) return securityHeaders(NextResponse.json({ error: "Não autorizado." }, { status: 401 }));
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const id = uuidSchema.safeParse((await context.params).id);
  if (!id.success) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado. Atualize a página e tente novamente." }, { status: 400 }));
  const [tenant, actions] = await Promise.all([
    pool.query(`SELECT id, slug, name, address_city, address_state, plan, subscription_status, created_at,
      trial_ends_at, paid_until, current_period_start, current_period_end, past_due_since, suspended_at, timezone,
      promotional_access_until, asaas_subscription_id, subscription_cancel_at_period_end
      FROM tenants WHERE id=$1 AND coalesce(is_demo,false)=false`, [id.data]),
    pool.query(`SELECT id, action, previous_state, new_state, created_at FROM admin_action_log WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 25`, [id.data]),
  ]);
  if (!tenant.rowCount) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 }));
  const t = tenant.rows[0];
  return securityHeaders(NextResponse.json({ establishment: t, access: getAccessState(t, new Date(), t.timezone || "America/Sao_Paulo"), actions: actions.rows }, { headers: { "Cache-Control": "private, no-store" } }));
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isAdminAuthenticated(request)) return securityHeaders(NextResponse.json({ error: "Não autorizado." }, { status: 401 }));
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const id = uuidSchema.safeParse((await context.params).id);
  if (!id.success) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado. Atualize a página e tente novamente." }, { status: 400 }));
  const parsed = await parseJson(request, GrantSchema);
  if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query(`SELECT id, subscription_status, paid_until, trial_ends_at,
      current_period_end, past_due_since, promotional_access_until, asaas_subscription_id FROM tenants
      WHERE id=$1 AND coalesce(is_demo,false)=false FOR UPDATE`, [id.data]);
    if (!current.rowCount) { await client.query("ROLLBACK"); return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 })); }
    const previous = current.rows[0];
    const now = new Date();
    const effectiveAccess = getAccessState(previous);
    const effectiveEnd = effectiveAccess.accessEndsAt ? new Date(effectiveAccess.accessEndsAt) : null;
    const base = effectiveAccess.allowed && effectiveEnd && effectiveEnd > now ? effectiveEnd : now;
    const until = parsed.data.unit === "days" ? new Date(base.getTime() + parsed.data.amount * 86_400_000) : addMonths(base, parsed.data.amount);
    const updated = await client.query(`UPDATE tenants SET promotional_access_until=$2,
      subscription_status=CASE WHEN subscription_status IN ('suspended','canceled') THEN 'active' ELSE subscription_status END,
      suspended_at=NULL, past_due_since=NULL, subscription_canceled_at=CASE WHEN subscription_status IN ('suspended','canceled') THEN NULL ELSE subscription_canceled_at END,
      updated_at=NOW() WHERE id=$1 RETURNING id, promotional_access_until, subscription_status`, [id.data, until.toISOString()]);
    await client.query(`INSERT INTO admin_action_log(tenant_id,action,previous_state,new_state) VALUES($1,'promotional_access_granted',$2::jsonb,$3::jsonb)`, [id.data, JSON.stringify({ ...previous, asaas_subscription_id: undefined }), JSON.stringify({ promotional_access_until: updated.rows[0].promotional_access_until, subscription_status: updated.rows[0].subscription_status, amount: parsed.data.amount, unit: parsed.data.unit })]);
    await client.query("COMMIT");
    return securityHeaders(NextResponse.json({ success: true, ...updated.rows[0] }));
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[admin] failed to grant promotional access", error);
    return securityHeaders(NextResponse.json({ error: "Não foi possível conceder o período promocional." }, { status: 500 }));
  } finally { client.release(); }
}
