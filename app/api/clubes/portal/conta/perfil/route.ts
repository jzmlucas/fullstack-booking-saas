import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { clubCustomerIdentity } from "@/lib/club-customer-account";
import { clubPortalIdentity } from "@/lib/club-portal";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { recordCustomerMessageConsent } from "@/lib/customer-message-consent";

const schema = z.object({ name: z.string().trim().min(2).max(160), whatsapp: z.string().min(10).max(24), consentMessages: z.boolean() }).strict();
const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }));

export async function PATCH(req: NextRequest) {
  if (!pool) return reply({ error: "Serviço indisponível." }, 503);
  const account = await clubCustomerIdentity(req);
  const slug = req.nextUrl.searchParams.get("slug") || "";
  const tenant = !account && slug ? await pool.query(`SELECT id FROM tenants WHERE slug=$1`, [slug]) : null;
  const legacyIdentity = !account && tenant?.rows[0] ? await clubPortalIdentity(req, tenant.rows[0].id) : null;
  if (!account && !legacyIdentity) return reply({ error: "Entre novamente para editar seu perfil." }, 401);
  const actorId = account?.id || legacyIdentity!.customerId;
  const limit = await consumeAuthRateLimit([`club-portal-profile:${actorId}`, `club-portal-profile-ip:${clientIpFrom(req)}`], 5);
  if (!limit.ok) return reply({ error: "Aguarde antes de alterar seu perfil novamente." }, 429);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Confira seu nome, WhatsApp e preferência de contato." }, 400);
  const digits = parsed.data.whatsapp.replace(/\D/g, "");
  const whatsapp = digits.length === 11 ? `+55${digits}` : digits.length === 13 && digits.startsWith("55") ? `+${digits}` : "";
  if (!/^\+55\d{11}$/.test(whatsapp)) return reply({ error: "Informe um WhatsApp brasileiro com DDD." }, 400);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (legacyIdentity) {
      const duplicate = await client.query(`SELECT id FROM customers WHERE tenant_id=$1 AND phone=$2 AND id<>$3 LIMIT 1`, [legacyIdentity.tenantId, whatsapp, legacyIdentity.customerId]);
      if (duplicate.rowCount) { await client.query("ROLLBACK"); return reply({ error: "Este WhatsApp já está cadastrado no estabelecimento." }, 409); }
      const before = await client.query(`SELECT consent_messages FROM customers WHERE tenant_id=$1 AND id=$2 FOR UPDATE`, [legacyIdentity.tenantId, legacyIdentity.customerId]);
      const updated = await client.query(`UPDATE customers SET name=$3,phone=$4,consent_messages=$5 WHERE tenant_id=$1 AND id=$2 RETURNING id`, [legacyIdentity.tenantId, legacyIdentity.customerId, parsed.data.name, whatsapp, parsed.data.consentMessages]);
      if (!updated.rowCount) { await client.query("ROLLBACK"); return reply({ error: "Cliente não encontrado." }, 404); }
      if (before.rows[0] && Boolean(before.rows[0].consent_messages) !== parsed.data.consentMessages) {
        await recordCustomerMessageConsent(client, { tenantId: legacyIdentity.tenantId, customerId: legacyIdentity.customerId, actorId: legacyIdentity.customerId, actorType: "user", consented: parsed.data.consentMessages, previous: Boolean(before.rows[0].consent_messages), source: "customer_portal", noticeVersion: "customer-account-whatsapp-v1" });
      }
      await client.query("COMMIT");
      return reply({ success: true, name: parsed.data.name, whatsapp, consentMessages: parsed.data.consentMessages });
    }
    if (!account) { await client.query("ROLLBACK"); return reply({ error: "Conta não encontrada." }, 401); }
    const links = await client.query(`SELECT l.tenant_id,l.customer_id,c.consent_messages FROM club_customer_tenant_links l JOIN customers c ON c.tenant_id=l.tenant_id AND c.id=l.customer_id WHERE l.account_id=$1 FOR UPDATE OF l,c`, [account.id]);
    for (const link of links.rows) {
      const duplicate = await client.query(`SELECT id FROM customers WHERE tenant_id=$1 AND phone=$2 AND id<>$3 LIMIT 1`, [link.tenant_id, whatsapp, link.customer_id]);
      if (duplicate.rowCount) { await client.query("ROLLBACK"); return reply({ error: "Este WhatsApp já está cadastrado em um dos estabelecimentos vinculados. Fale com o estabelecimento para atualizar o contato." }, 409); }
    }
    const updated = await client.query(`UPDATE club_customer_accounts SET name=$2,whatsapp=$3,consent_messages=$4,updated_at=now() WHERE id=$1 RETURNING id`, [account.id, parsed.data.name, whatsapp, parsed.data.consentMessages]);
    if (!updated.rowCount) { await client.query("ROLLBACK"); return reply({ error: "Conta não encontrada." }, 404); }
    for (const link of links.rows) {
      await client.query(`UPDATE customers SET name=$3,phone=$4,consent_messages=$5 WHERE tenant_id=$1 AND id=$2`, [link.tenant_id, link.customer_id, parsed.data.name, whatsapp, parsed.data.consentMessages]);
      if (Boolean(link.consent_messages) !== parsed.data.consentMessages) {
        await recordCustomerMessageConsent(client, { tenantId: link.tenant_id, customerId: link.customer_id, actorId: account.id, actorType: "user", consented: parsed.data.consentMessages, previous: Boolean(link.consent_messages), source: "customer_portal", noticeVersion: "customer-account-whatsapp-v1" });
      }
    }
    await client.query("COMMIT");
    return reply({ success: true, name: parsed.data.name, whatsapp, consentMessages: parsed.data.consentMessages });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if ((error as { code?: string })?.code === "23505") return reply({ error: "Este WhatsApp já está em uso." }, 409);
    return reply({ error: "Não foi possível salvar seu perfil." }, 500);
  } finally { client.release(); }
}
