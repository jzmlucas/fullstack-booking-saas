import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { clubPortalIdentity } from "@/lib/club-portal";
import { merchantAsaasFetch } from "@/lib/club-merchant-asaas";
import { merchantMpFetch } from "@/lib/club-mercadopago-client";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";

const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }));
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel") }).strict(),
  z.object({ action: z.literal("reactivate") }).strict(),
  z.object({ action: z.literal("undo-plan-change") }).strict(),
  z.object({ action: z.literal("change-plan"), planId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("change-payment"), billingType: z.enum(["PIX", "BOLETO", "CREDIT_CARD"]) }).strict(),
]);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!pool) return reply({ error: "Serviço indisponível." }, 503);
  const { id } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Confira a alteração solicitada." }, 400);
  const tenant = await pool.query(`SELECT id,slug FROM tenants WHERE slug=$1`, [req.nextUrl.searchParams.get("slug") || ""]);
  if (!tenant.rowCount) return reply({ error: "Estabelecimento não encontrado." }, 404);
  const identity = await clubPortalIdentity(req, tenant.rows[0].id);
  if (!identity) return reply({ error: "Entre novamente para gerenciar sua assinatura." }, 401);
  const limit = await consumeAuthRateLimit([`club-portal-sub:${identity.customerId}`, `club-portal-sub-ip:${clientIpFrom(req)}`], 8);
  if (!limit.ok) return reply({ error: "Aguarde antes de tentar outra alteração." }, 429);
  const current = await pool.query(`SELECT s.id,s.tenant_id,s.plan_id,s.plan_version_id,s.pending_plan_id,s.customer_id,s.status,s.period_end,s.cancel_at_period_end,
      s.payment_provider,s.asaas_subscription_id,s.provider_subscription_id,s.billing_type,s.asaas_customer_id,p.cycle_months,p.price_cents
    FROM club_subscriptions s JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
    WHERE s.id=$1 AND s.tenant_id=$2 AND s.customer_id=$3`, [id, identity.tenantId, identity.customerId]);
  if (!current.rowCount) return reply({ error: "Assinatura não encontrada." }, 404);
  const sub = current.rows[0];
  const providerId = sub.payment_provider === "asaas" ? sub.asaas_subscription_id : sub.provider_subscription_id;
  try {
    if (parsed.data.action === "cancel" || parsed.data.action === "reactivate") {
      const reactivating = parsed.data.action === "reactivate";
      if (reactivating && !sub.cancel_at_period_end) return reply({ error: "Esta assinatura não tem cancelamento agendado." }, 409);
      if (reactivating && (!sub.period_end || new Date(sub.period_end).getTime() <= Date.now())) return reply({ error: "O período de acesso terminou. Escolha um plano disponível para assinar novamente." }, 409);
      if (!reactivating && !["active", "grace", "cancel_at_period_end", "pending"].includes(sub.status)) return reply({ error: "Esta assinatura não pode ser cancelada neste momento." }, 409);
      if (sub.status !== "pending" && !reactivating && (!sub.period_end || new Date(sub.period_end).getTime() <= Date.now())) return reply({ error: "O período de acesso já terminou." }, 409);
      if (providerId) {
        if (sub.payment_provider === "asaas") await merchantAsaasFetch(pool, sub.tenant_id, "PUT", `/subscriptions/${encodeURIComponent(providerId)}`, { status: reactivating ? "ACTIVE" : "INACTIVE", ...(reactivating ? { nextDueDate: sub.period_end ? new Date(sub.period_end).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10) } : {}) });
        else await merchantMpFetch(pool, sub.tenant_id, "PUT", `/preapproval/${encodeURIComponent(providerId)}`, { status: reactivating ? "authorized" : "paused" }, `club-sub-${id}-${reactivating ? "resume" : "pause"}-${Date.now()}`);
      }
      const result = reactivating
        ? await pool.query(`UPDATE club_subscriptions SET status='active',cancel_at_period_end=false,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND customer_id=$3 AND cancel_at_period_end=true RETURNING id`, [sub.tenant_id, id, identity.customerId])
        : sub.status === "pending"
          ? await pool.query(`UPDATE club_subscriptions SET status='canceled',cancel_at_period_end=false,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND customer_id=$3 RETURNING id`, [sub.tenant_id, id, identity.customerId])
          : await pool.query(`UPDATE club_subscriptions SET status='cancel_at_period_end',cancel_at_period_end=true,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND customer_id=$3 RETURNING id`, [sub.tenant_id, id, identity.customerId]);
      if (!result.rowCount) return reply({ error: "Sua assinatura foi atualizada. Recarregue a página para ver os dados mais recentes." }, 409);
      return reply({ success: true, status: reactivating ? "active" : sub.status === "pending" ? "canceled" : "cancel_at_period_end" });
    }

    if (parsed.data.action === "undo-plan-change") {
      if (!sub.pending_plan_id) return reply({ error: "Não há troca de plano agendada." }, 409);
      if (!providerId) return reply({ error: "Não foi possível atualizar a cobrança desta assinatura." }, 409);
      if (sub.payment_provider === "asaas") {
        const cycle = ({ 1: "MONTHLY", 3: "QUARTERLY", 6: "SEMIANNUALLY", 12: "YEARLY" } as Record<number,string>)[Number(sub.cycle_months)];
        await merchantAsaasFetch(pool, sub.tenant_id, "PUT", `/subscriptions/${encodeURIComponent(providerId)}`, { value: Number(sub.price_cents) / 100, cycle, updatePendingPayments: true });
      } else {
        await merchantMpFetch(pool, sub.tenant_id, "PUT", `/preapproval/${encodeURIComponent(providerId)}`, { auto_recurring: { frequency: Number(sub.cycle_months), frequency_type: "months", transaction_amount: Number(sub.price_cents) / 100, currency_id: "BRL" } }, `club-plan-undo-${id}-${Date.now()}`);
      }
      await pool.query(`UPDATE club_subscriptions SET pending_plan_id=NULL,pending_plan_version_id=NULL,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND customer_id=$3`, [sub.tenant_id, id, identity.customerId]);
      return reply({ success: true });
    }
    if (!["active", "grace", "cancel_at_period_end"].includes(sub.status) || sub.cancel_at_period_end) return reply({ error: "Só é possível alterar uma assinatura ativa, sem cancelamento agendado." }, 409);
    if (parsed.data.action === "change-payment") {
      const billingType = parsed.data.billingType;
      if (billingType === "CREDIT_CARD") return reply({ error: "Não é possível trocar o cartão por aqui. Faça a alteração na sua conta de pagamentos ou fale com o estabelecimento." }, 409);
      if (sub.payment_provider !== "asaas" || !providerId) return reply({ error: "A alteração deste meio de pagamento ainda não está disponível para assinaturas Mercado Pago." }, 409);
      await merchantAsaasFetch(pool, sub.tenant_id, "PUT", `/subscriptions/${encodeURIComponent(providerId)}`, { billingType, updatePendingPayments: true });
      await pool.query(`UPDATE club_subscriptions SET billing_type=$3,updated_at=now() WHERE tenant_id=$1 AND id=$2 AND customer_id=$4`, [sub.tenant_id, id, billingType, identity.customerId]);
      return reply({ success: true, billingType });
    }

    const target = await pool.query(`SELECT p.id,p.name,p.price_cents,p.cycle_months,v.id AS version_id FROM club_plans p
      JOIN LATERAL (SELECT id FROM club_plan_versions WHERE tenant_id=p.tenant_id AND plan_id=p.id ORDER BY version DESC LIMIT 1) v ON true
      WHERE p.tenant_id=$1 AND p.id=$2 AND p.status='published'`, [sub.tenant_id, parsed.data.planId]);
    if (!target.rowCount) return reply({ error: "O novo plano não está disponível." }, 404);
    const plan = target.rows[0];
    if (plan.id === sub.plan_id) return reply({ error: "Esta assinatura já está neste plano." }, 409);
    if (sub.pending_plan_id) return reply({ error: "Já existe uma troca de plano aguardando a próxima cobrança." }, 409);
    const pending = await pool.query(`SELECT 1 FROM club_billing_cycles c JOIN club_payments p ON p.tenant_id=c.tenant_id AND p.billing_cycle_id=c.id
      WHERE c.tenant_id=$1 AND c.subscription_id=$2 AND p.status IN ('pending','overdue') LIMIT 1`, [sub.tenant_id, id]);
    if (pending.rowCount) return reply({ error: "Há uma cobrança pendente. Resolva-a antes de trocar o plano." }, 409);
    if (!providerId) return reply({ error: "Não foi possível atualizar a cobrança desta assinatura." }, 409);
    if (sub.payment_provider === "asaas") {
      const cycle = ({ 1: "MONTHLY", 3: "QUARTERLY", 6: "SEMIANNUALLY", 12: "YEARLY" } as Record<number,string>)[Number(plan.cycle_months)];
      await merchantAsaasFetch(pool, sub.tenant_id, "PUT", `/subscriptions/${encodeURIComponent(providerId)}`, { value: Number(plan.price_cents) / 100, cycle, updatePendingPayments: true });
    } else {
      await merchantMpFetch(pool, sub.tenant_id, "PUT", `/preapproval/${encodeURIComponent(providerId)}`, { auto_recurring: { frequency: Number(plan.cycle_months), frequency_type: "months", transaction_amount: Number(plan.price_cents) / 100, currency_id: "BRL" } }, `club-plan-${id}-${plan.id}-${Date.now()}`);
    }
    const updated = await pool.query(`UPDATE club_subscriptions SET pending_plan_id=$3,pending_plan_version_id=$4,updated_at=now()
      WHERE tenant_id=$1 AND id=$2 AND customer_id=$5 AND plan_id=$6 AND pending_plan_id IS NULL AND status IN ('active','grace') RETURNING id`, [sub.tenant_id, id, plan.id, plan.version_id, identity.customerId, sub.plan_id]);
    if (!updated.rowCount) return reply({ error: "A assinatura mudou durante a atualização. Fale com o estabelecimento para conferir a cobrança." }, 409);
    return reply({ success: true, scheduled: true, plan: { id: plan.id, name: plan.name, price_cents: plan.price_cents, cycle_months: plan.cycle_months } });
  } catch (error) {
    console.error("[club-portal-subscription-update]", error instanceof Error ? error.name : "unknown");
    return reply({ error: "Não foi possível confirmar a alteração. Confira sua assinatura antes de tentar novamente." }, 502);
  }
}
