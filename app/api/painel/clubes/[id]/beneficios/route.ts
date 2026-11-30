import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";

const uuid = z.string().uuid();
const input = z.object({ serviceId: uuid.nullable(), credits: z.number().int().min(1).max(10000) }).strict();
const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }));
type Context = { params: Promise<{ id: string }> };

async function authorize(req: NextRequest, write: boolean) {
  const auth = await requireAuth(req, write ? ["owner"] : ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return { error: auth.errorResponse } as const;
  const limit = await enforceRateLimit(req, write ? RATE_LIMITS.panelCreate : RATE_LIMITS.panelRead,
    rateLimitDimensions(req, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!limit.allowed) return { error: rateLimitResponse(limit) } as const;
  return { user: auth.user } as const;
}

export async function GET(req: NextRequest, { params }: Context) {
  const auth = await authorize(req, false);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!uuid.safeParse(id).success) return reply({ error: "Clube inválido" }, 400);
  if (!pool) return reply({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, 503);
  try {
    const result = await pool.query(`SELECT b.id,b.service_id,s.name AS service_name,b.credits
      FROM club_plan_benefits b LEFT JOIN services s ON s.tenant_id=b.tenant_id AND s.id=b.service_id
      WHERE b.tenant_id=$1 AND b.plan_id=$2 AND b.benefit_type='credits' ORDER BY s.name NULLS FIRST,b.id`,
    [auth.user.tenantId, id]);
    return reply({ benefits: result.rows });
  } catch { return reply({ error: "Não foi possível carregar benefícios" }, 500); }
}

export async function POST(req: NextRequest, { params }: Context) {
  const auth = await authorize(req, true);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!uuid.safeParse(id).success) return reply({ error: "Clube inválido" }, 400);
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Informe um serviço válido e a quantidade de créditos" }, 400);
  if (!pool) return reply({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const plan = await client.query("SELECT status FROM club_plans WHERE tenant_id=$1 AND id=$2 FOR UPDATE", [auth.user.tenantId, id]);
    if (!plan.rowCount) { await client.query("ROLLBACK"); return reply({ error: "Clube não encontrado" }, 404); }
    if (plan.rows[0].status !== "draft") { await client.query("ROLLBACK"); return reply({ error: "Benefícios só podem ser alterados em clubes em rascunho" }, 409); }
    const inserted = await client.query(`INSERT INTO club_plan_benefits(tenant_id,plan_id,service_id,benefit_type,credits)
      VALUES($1,$2,$3,'credits',$4) RETURNING id,service_id,credits`, [auth.user.tenantId, id, parsed.data.serviceId, parsed.data.credits]);
    await client.query(`UPDATE club_plan_versions SET terms=jsonb_set(terms,'{benefits}',
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',b.id,'service_id',b.service_id,'credits',b.credits)
        ORDER BY b.id) FROM club_plan_benefits b WHERE b.tenant_id=$1 AND b.plan_id=$2 AND b.benefit_type='credits'),'[]'::jsonb),true)
      WHERE tenant_id=$1 AND plan_id=$2 AND version=(SELECT max(version) FROM club_plan_versions WHERE tenant_id=$1 AND plan_id=$2)`, [auth.user.tenantId, id]);
    await client.query("COMMIT");
    return reply({ benefit: inserted.rows[0] }, 201);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if ((error as { code?: string }).code === "23503") return reply({ error: "Serviço não encontrado neste estabelecimento" }, 400);
    return reply({ error: "Não foi possível adicionar o benefício" }, 500);
  } finally { client.release(); }
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const auth = await authorize(req, true);
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const benefitId = req.nextUrl.searchParams.get("benefitId");
  if (!uuid.safeParse(id).success || !uuid.safeParse(benefitId).success) return reply({ error: "Clube ou benefício inválido" }, 400);
  if (!pool) return reply({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, 503);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const plan = await client.query("SELECT status FROM club_plans WHERE tenant_id=$1 AND id=$2 FOR UPDATE", [auth.user.tenantId, id]);
    if (!plan.rowCount) { await client.query("ROLLBACK"); return reply({ error: "Clube não encontrado" }, 404); }
    if (plan.rows[0].status !== "draft") { await client.query("ROLLBACK"); return reply({ error: "Benefícios só podem ser alterados em clubes em rascunho" }, 409); }
    const deleted = await client.query("DELETE FROM club_plan_benefits WHERE tenant_id=$1 AND plan_id=$2 AND id=$3 RETURNING id", [auth.user.tenantId, id, benefitId]);
    if (!deleted.rowCount) { await client.query("ROLLBACK"); return reply({ error: "Benefício não encontrado" }, 404); }
    await client.query(`UPDATE club_plan_versions SET terms=jsonb_set(terms,'{benefits}',
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',b.id,'service_id',b.service_id,'credits',b.credits)
        ORDER BY b.id) FROM club_plan_benefits b WHERE b.tenant_id=$1 AND b.plan_id=$2 AND b.benefit_type='credits'),'[]'::jsonb),true)
      WHERE tenant_id=$1 AND plan_id=$2 AND version=(SELECT max(version) FROM club_plan_versions WHERE tenant_id=$1 AND plan_id=$2)`, [auth.user.tenantId, id]);
    await client.query("COMMIT");
    return reply({ deleted: true });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return reply({ error: "Não foi possível remover o benefício" }, 409);
  } finally { client.release(); }
}
