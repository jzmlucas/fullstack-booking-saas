import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";

const schema = z.object({ customerId: z.string().uuid() }).strict();
const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status }));

/** Staff must confirm identity with the customer before linking historical subscriptions. */
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req, ["owner", "reception"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(req, RATE_LIMITS.panelCreate,
    rateLimitDimensions(req, {type:"user",value:auth.user.id}, {type:"tenant",value:auth.user.tenantId}));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return reply({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, 503);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Cliente inválido." }, 400);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const customer = await client.query(`SELECT id,phone FROM customers WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [auth.user.tenantId,parsed.data.customerId]);
    if (!customer.rows[0]) { await client.query("ROLLBACK"); return reply({ error: "Cliente não encontrado." }, 404); }
    const account = await client.query(`SELECT id FROM club_customer_accounts WHERE whatsapp=$1`, [customer.rows[0].phone]);
    if (!account.rows[0]) { await client.query("ROLLBACK"); return reply({ error: "O cliente ainda não criou uma conta de clubes com este WhatsApp." }, 404); }
    const conflict = await client.query(`SELECT account_id FROM club_customer_tenant_links WHERE tenant_id=$1 AND (customer_id=$2 OR account_id=$3)`, [auth.user.tenantId,parsed.data.customerId,account.rows[0].id]);
    if (conflict.rows[0]) {
      await client.query("ROLLBACK");
      return conflict.rows[0].account_id === account.rows[0].id ? reply({ success: true, alreadyLinked: true }) : reply({ error: "Este cliente já está vinculado a outra conta." }, 409);
    }
    await client.query(`INSERT INTO club_customer_tenant_links(tenant_id,customer_id,account_id) VALUES($1,$2,$3)`, [auth.user.tenantId,parsed.data.customerId,account.rows[0].id]);
    await client.query(`INSERT INTO club_audit_log(tenant_id,actor_id,action,target_type,target_id,details)
      VALUES($1,$2,'portal_account_linked','customer',$3,$4::jsonb)`,
      [auth.user.tenantId,auth.user.id,parsed.data.customerId,JSON.stringify({accountId:account.rows[0].id})]);
    await client.query("COMMIT");
    return reply({ success: true });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return reply({ error: (error as {code?:string})?.code === "23505" ? "A conta já está vinculada." : "Não foi possível vincular a conta." }, 409);
  } finally { client.release(); }
}
