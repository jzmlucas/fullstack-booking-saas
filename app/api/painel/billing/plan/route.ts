import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { parseJson } from "@/lib/api-validation";
import { pool } from "@/lib/db";
import { PLAN_LIMITS, TenantPlan, isTenantPlan } from "@/lib/types";
import {
  MIN_PRORATION_CENTS,
  addMonths,
  applyPlanNow,
  classifyPlanChange,
  clearPendingPlan,
  countActiveProfessionals,
  formatCents,
  professionalsBlocker,
  prorationCents,
  runBillingMaintenance,
  toAsaasDate,
} from "@/lib/billing";
import { AsaasApiError, AsaasNotConfiguredError, asaasFetch, asaasSetSubscriptionValue, asaasCardSubscriptionUpdatesEnabled } from "@/lib/asaas";
import { publicApiErrorMessage } from "@/lib/utils";

const ChangePlanSchema = z.object({
  plan: z.enum(["essencial", "profissional", "equipe"]),
  billingType: z.enum(["PIX", "BOLETO", "CREDIT_CARD"]).optional(),
}).strict();

class BillingRuleError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

const lockKey = (tenantId: string) => `billing:${tenantId}`;

async function withTenantLock<T>(tenantId: string, fn: (client: any) => Promise<T>): Promise<T> {
  const client = await pool!.connect();
  try {
    await client.query(`SELECT pg_advisory_lock(hashtextextended($1::text, 0))`, [lockKey(tenantId)]);
    return await fn(client);
  } finally {
    await client.query(`SELECT pg_advisory_unlock(hashtextextended($1::text, 0))`, [lockKey(tenantId)]).catch(() => {});
    client.release();
  }
}

async function loadTenant(client: any, tenantId: string) {
  const { rows } = await client.query(
    `SELECT id, plan, subscription_status, billing_type, asaas_customer_id, asaas_subscription_id,
            current_period_start, current_period_end, cycle_ends_at,
            pending_plan, pending_plan_kind, pending_plan_payment_id
       FROM tenants WHERE id = $1`,
    [tenantId]
  );
  return rows[0];
}

/** Remove a cobrança avulsa de um upgrade pendente (melhor esforço: se já foi paga, o Asaas recusa). */
async function discardPendingPayment(tenant: any) {
  if (tenant.pending_plan_kind === "upgrade" && tenant.pending_plan_payment_id) {
    await asaasFetch("DELETE", `/payments/${encodeURIComponent(tenant.pending_plan_payment_id)}`).catch((err) => {
      console.error("[billing] não foi possível remover a cobrança pendente", err?.message);
    });
  }
}

/**
 * POST — pede troca de plano.
 *
 *  Sem cobrança ativa (teste grátis)        -> vale na hora, sem custo.
 *  Conta paga, upgrade                       -> gera cobrança avulsa da diferença proporcional;
 *                                               o plano novo vale quando ela é paga (webhook).
 *  Conta paga, downgrade                     -> agendado para o fim do período já pago.
 *  Em atraso, suspensa ou cancelada          -> bloqueado (regularizar ou assinar de novo).
 */
export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"], { allowBilling: true });
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.billing, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return NextResponse.json({ error: "Não foi possível acessar a cobrança agora. Tente novamente em instantes." }, { status: 503 });

  const parsed = await parseJson(request, ChangePlanSchema);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const target = parsed.data.plan as TenantPlan;
  const tenantId = auth.user.tenantId;

  try {
    // A manutenção usa sua própria conexão. Execute-a antes do advisory lock da
    // operação para evitar contenção entre duas conexões do mesmo tenant.
    await runBillingMaintenance(tenantId).catch((error) => {
      console.error("[billing plan maintenance]", error);
    });

    const result = await withTenantLock(tenantId, async (client) => {
      const tenant = await loadTenant(client, tenantId);
      if (!tenant) throw new BillingRuleError("Estabelecimento não encontrado.", 404);
      if (!isTenantPlan(tenant.plan)) throw new BillingRuleError("Plano do estabelecimento inválido.", 500);
      const current: TenantPlan = tenant.plan;
      const kind = classifyPlanChange(current, target);
      if (target === current) {
        throw new BillingRuleError(
          tenant.pending_plan
            ? "Você já está neste plano. Para desistir da mudança agendada, cancele-a na tela de plano."
            : "Você já está neste plano.",
          400
        );
      }
      if (tenant.pending_plan === target) {
        throw new BillingRuleError("Esta mudança já está agendada ou aguardando pagamento.", 409);
      }

      const status: string = tenant.subscription_status;
      if (["past_due", "suspended", "canceled"].includes(status)) {
        throw new BillingRuleError(
          status === "canceled"
            ? "A assinatura foi cancelada. Assine novamente para escolher um plano."
            : "Há uma mensalidade em atraso. Pague a fatura pendente para voltar a trocar de plano.",
          409
        );
      }

      const activeProfessionals = await countActiveProfessionals(client, tenantId);
      if (kind === "downgrade") {
        const blocker = professionalsBlocker(target, activeProfessionals);
        if (blocker) throw new BillingRuleError(blocker, 409);
      }

      const subscriptionId: string | null = tenant.asaas_subscription_id;
      const hasPaidSubscription = status === "active" && Boolean(subscriptionId);

      if (
        subscriptionId &&
        tenant.billing_type === "CREDIT_CARD" &&
        !asaasCardSubscriptionUpdatesEnabled()
      ) {
        throw new BillingRuleError(
          "Alterações de plano em assinaturas de cartão exigem a tokenização de cartão do Asaas. Solicite a habilitação no ambiente de Produção ou cancele e assine novamente com o novo plano.",
          409
        );
      }

      // 1) Teste grátis (com ou sem assinatura já criada): sem nada a cobrar agora.
      if (!hasPaidSubscription) {
        if (subscriptionId) await asaasSetSubscriptionValue(subscriptionId, target);
        await client.query("BEGIN");
        try {
          await applyPlanNow(client, tenantId, target);
          await client.query("COMMIT");
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        }
        return {
          mode: "immediate" as const,
          plan: target,
          message: subscriptionId
            ? `Plano ${PLAN_LIMITS[target].name} ativado. A primeira cobrança já sai com o novo valor.`
            : `Plano ${PLAN_LIMITS[target].name} ativado. Você só começa a pagar quando assinar.`,
        };
      }

      // 2) Conta paga e ativa.
      if (kind === "downgrade") {
        const periodEnd = tenant.current_period_end
          ? new Date(tenant.current_period_end)
          : tenant.cycle_ends_at ? new Date(tenant.cycle_ends_at) : null;
        if (!periodEnd) throw new BillingRuleError("Não foi possível identificar o fim do período pago.", 500);
        await discardPendingPayment(tenant);
        // O downgrade deve afetar apenas as cobranças futuras. Não altere uma
        // cobrança já gerada para o período atual que já foi pago.
        await asaasFetch("PUT", `/subscriptions/${encodeURIComponent(subscriptionId!)}`, {
          value: PLAN_LIMITS[target].priceMonthly,
          description: `FolhaAgenda - Plano ${PLAN_LIMITS[target].name}`,
          updatePendingPayments: false,
        });
        await client.query(
          `UPDATE tenants
              SET pending_plan = $2, pending_plan_kind = 'downgrade', pending_plan_effective_at = $3,
                  pending_plan_payment_id = NULL, pending_plan_amount_cents = NULL,
                  pending_plan_invoice_url = NULL, updated_at = NOW()
            WHERE id = $1`,
          [tenantId, target, periodEnd.toISOString()]
        );
        return {
          mode: "scheduled" as const,
          plan: target,
          effectiveAt: periodEnd.toISOString(),
          message: `Downgrade agendado. Você continua no plano ${PLAN_LIMITS[current].name} até ${periodEnd.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}, e a próxima mensalidade já vem com o valor do ${PLAN_LIMITS[target].name}.`,
        };
      }

      // upgrade em conta paga
      const periodEnd = tenant.current_period_end
        ? new Date(tenant.current_period_end)
        : tenant.cycle_ends_at ? new Date(tenant.cycle_ends_at) : null;
      if (!periodEnd) throw new BillingRuleError("Não foi possível identificar o fim do período pago.", 500);
      const periodStart = tenant.current_period_start ? new Date(tenant.current_period_start) : addMonths(periodEnd, -1);
      const cents = prorationCents({ from: current, to: target, periodStart, periodEnd });

      await discardPendingPayment(tenant);

      // Diferença abaixo do mínimo do Asaas (fim do período): libera sem cobrança avulsa.
      if (cents < MIN_PRORATION_CENTS) {
        await asaasSetSubscriptionValue(subscriptionId!, target);
        await client.query("BEGIN");
        try {
          await applyPlanNow(client, tenantId, target);
          await client.query("COMMIT");
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        }
        return {
          mode: "immediate" as const,
          plan: target,
          message: `Plano ${PLAN_LIMITS[target].name} ativado. Como o período está acabando, não há diferença a pagar agora.`,
        };
      }

      const billingType = parsed.data.billingType || tenant.billing_type || "PIX";
      const payment = await asaasFetch<any>("POST", "/payments", {
        customer: tenant.asaas_customer_id,
        billingType,
        value: cents / 100,
        dueDate: toAsaasDate(new Date()),
        description: `FolhaAgenda - Upgrade para o plano ${PLAN_LIMITS[target].name} (diferença proporcional)`,
        externalReference: `plan-change:${tenantId}:${target}`,
      }, `plan-change:${tenantId}:${target}:${Date.now()}`);
      if (!payment?.id) throw new Error("Não foi possível gerar a cobrança do upgrade.");

      await client.query(
        `UPDATE tenants
            SET pending_plan = $2, pending_plan_kind = 'upgrade', pending_plan_effective_at = NULL,
                pending_plan_payment_id = $3, pending_plan_amount_cents = $4,
                pending_plan_invoice_url = $5, updated_at = NOW()
          WHERE id = $1`,
        [tenantId, target, payment.id, cents, payment.invoiceUrl || payment.bankSlipUrl || null]
      );
      return {
        mode: "checkout" as const,
        plan: target,
        amountCents: cents,
        invoiceUrl: payment.invoiceUrl || payment.bankSlipUrl || null,
        message: `Pague ${formatCents(cents)} (diferença até o fim do período) para liberar o plano ${PLAN_LIMITS[target].name} agora.`,
      };
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    if (err instanceof BillingRuleError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof AsaasNotConfiguredError) return NextResponse.json({ error: err.message }, { status: 503 });
    if (err instanceof AsaasApiError) {
      const description = err.errors[0]?.description;
      return NextResponse.json({
        error: description || "O Asaas recusou a alteração do plano. Confira os dados de cobrança e tente novamente.",
        code: "ASAAS_PLAN_CHANGE_FAILED",
      }, { status: err.status >= 400 && err.status < 500 ? 422 : 502 });
    }
    console.error("[billing plan]", err);
    return NextResponse.json({ error: publicApiErrorMessage(err, "Não foi possível alterar o plano. Tente novamente em alguns instantes.") }, { status: 502 });
  }
}

/** DELETE — desiste de uma mudança pendente (upgrade não pago ou downgrade agendado). */
export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"], { allowBilling: true });
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.billing, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return NextResponse.json({ error: "Não foi possível acessar a cobrança agora. Tente novamente em instantes." }, { status: 503 });
  const tenantId = auth.user.tenantId;

  try {
    const message = await withTenantLock(tenantId, async (client) => {
      const tenant = await loadTenant(client, tenantId);
      if (!tenant) throw new BillingRuleError("Estabelecimento não encontrado.", 404);
      if (!tenant.pending_plan) throw new BillingRuleError("Não há mudança de plano pendente.", 404);

      if (tenant.pending_plan_kind === "downgrade" && tenant.asaas_subscription_id && isTenantPlan(tenant.plan)) {
        // Volta o valor da assinatura para o plano atual.
        await asaasSetSubscriptionValue(tenant.asaas_subscription_id, tenant.plan);
      }
      await discardPendingPayment(tenant);
      await clearPendingPlan(client, tenantId);
      return "Mudança de plano cancelada. Você continua no plano atual.";
    });
    return NextResponse.json({ success: true, message });
  } catch (err) {
    if (err instanceof BillingRuleError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof AsaasNotConfiguredError) return NextResponse.json({ error: err.message }, { status: 503 });
    console.error("[billing plan cancel]", err);
    return NextResponse.json({ error: publicApiErrorMessage(err, "Não foi possível cancelar a mudança.") }, { status: 502 });
  }
}
