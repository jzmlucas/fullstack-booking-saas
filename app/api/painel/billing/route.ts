import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { pool } from "@/lib/db";
import { getAccessState } from "@/lib/billing-access";
import { PLAN_LIMITS, PLAN_ORDER, TenantPlan, annualPriceCents, annualSavingsCents, isTenantPlan } from "@/lib/types";
import {
  addMonths,
  classifyPlanChange,
  countActiveProfessionals,
  prorationCents,
  professionalsBlocker,
  runBillingMaintenance,
} from "@/lib/billing";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"], { allowBilling: true });
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelSensitive, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 });

  // Aplica downgrades vencidos e suspensões antes de mostrar o estado.
  await runBillingMaintenance(auth.user.tenantId).catch((err) => console.error("[billing maintenance]", err));

  const { rows } = await pool.query(
    `SELECT id, plan, subscription_status, trial_ends_at, billing_type, billing_cycle, billing_cycle_preference, pending_billing_cycle,
            asaas_customer_id, asaas_subscription_id, asaas_checkout_id, billing_cpf_cnpj,
            current_period_start, current_period_end, cycle_ends_at, past_due_since, paid_until, promotional_access_until,
            pending_plan, pending_plan_kind, pending_plan_effective_at,
            pending_plan_amount_cents, pending_plan_invoice_url,
            subscription_cancel_at_period_end, subscription_cancel_requested_at
       FROM tenants WHERE id = $1`,
    [auth.user.tenantId]
  );
  const tenant = rows[0];
  if (!tenant) return NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 });
  if (!isTenantPlan(tenant.plan)) return NextResponse.json({ error: "Plano do estabelecimento inválido." }, { status: 500 });
  const currentPlan: TenantPlan = tenant.plan;
  const access = getAccessState(tenant, new Date(), "America/Sao_Paulo");

  const [activeProfessionals, usageRes] = await Promise.all([
    countActiveProfessionals(pool, auth.user.tenantId),
    pool.query(
      `SELECT used_messages, reserved_messages, limit_messages, cycle_started_at, cycle_ends_at
         FROM whatsapp_message_cycles WHERE tenant_id = $1 ORDER BY cycle_started_at DESC LIMIT 1`,
      [auth.user.tenantId]
    ),
  ]);
  const cycle = usageRes.rows[0];

  const periodEnd: Date | null = tenant.current_period_end
    ? new Date(tenant.current_period_end)
    : tenant.cycle_ends_at ? new Date(tenant.cycle_ends_at) : null;
  const periodStart: Date | null = tenant.current_period_start
    ? new Date(tenant.current_period_start)
    : periodEnd ? addMonths(periodEnd, -1) : null;
  const paidSubscription = access.state === "active" && Boolean(tenant.asaas_subscription_id);

  const trialEndsAt = tenant.trial_ends_at ? new Date(tenant.trial_ends_at) : null;
  const trialDaysLeft = access.state === "trialing" ? access.daysRemaining : null;

  const plans = PLAN_ORDER.map((id) => {
    const config = PLAN_LIMITS[id];
    const relation = id === currentPlan ? "current" : classifyPlanChange(currentPlan, id);
    let prorationAmountCents: number | null = null;
    if (relation === "upgrade" && paidSubscription && periodStart && periodEnd) {
      prorationAmountCents = prorationCents({ from: currentPlan, to: id, periodStart, periodEnd });
    }
    return {
      id,
      name: config.name,
      priceMonthly: config.priceMonthly,
      annualPriceCents: annualPriceCents(id),
      annualSavingsCents: annualSavingsCents(id),
      maxProfessionals: config.maxProfessionals,
      whatsappQuota: config.monthlyWhatsAppQuota,
      features: config.features,
      relation,
      prorationAmountCents,
      blocker: relation === "downgrade" ? professionalsBlocker(id, activeProfessionals) : null,
    };
  });

  const current = PLAN_LIMITS[currentPlan];
  return NextResponse.json({
    billing: {
      plan: current.name,
      planId: currentPlan,
      monthlyPrice: current.priceMonthly,
      billingCycle: tenant.billing_cycle || "monthly",
      billingCyclePreference: tenant.billing_cycle_preference || "annual",
      pendingBillingCycle: tenant.pending_billing_cycle,
      contractedAmountCents: (tenant.billing_cycle === "annual" ? annualPriceCents(currentPlan) : current.priceMonthly * 100),
      status: access.state,
      subscriptionStatus: tenant.subscription_status,
      trialEndsAt: tenant.trial_ends_at,
      trialDaysLeft,
      billingType: tenant.billing_type,
      hasCustomer: Boolean(tenant.asaas_customer_id),
      hasSubscription: Boolean(tenant.asaas_subscription_id),
      hasPendingCheckout: Boolean(tenant.asaas_checkout_id),
      billingProfileConfigured: Boolean(tenant.billing_cpf_cnpj),
      currentPeriodEnd: periodEnd ? periodEnd.toISOString() : null,
      subscriptionCancelAtPeriodEnd: Boolean(tenant.subscription_cancel_at_period_end),
      subscriptionCancelRequestedAt: tenant.subscription_cancel_requested_at,
      pastDueSince: tenant.past_due_since,
      graceEndsAt: access.graceEndsAt,
      accessEndsAt: access.accessEndsAt,
      accessAllowed: access.allowed,
      activeProfessionals,
      plans,
      pending: tenant.pending_plan
        ? {
            plan: tenant.pending_plan,
            planName: PLAN_LIMITS[tenant.pending_plan as TenantPlan]?.name,
            kind: tenant.pending_plan_kind,
            effectiveAt: tenant.pending_plan_effective_at,
            amountCents: tenant.pending_plan_amount_cents,
            invoiceUrl: tenant.pending_plan_invoice_url,
          }
        : null,
      whatsapp: cycle
        ? {
            used: Number(cycle.used_messages),
            reserved: Number(cycle.reserved_messages),
            limit: Number(cycle.limit_messages),
            cycleEndsAt: cycle.cycle_ends_at,
          }
        : { used: 0, reserved: 0, limit: current.monthlyWhatsAppQuota, cycleEndsAt: periodEnd ? periodEnd.toISOString() : null },
    },
  });
}
