import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  enforceRateLimit,
  rateLimitResponse,
  rateLimitDimensions,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { parseJson } from "@/lib/api-validation";
import { PLAN_LIMITS, annualPriceCents, isTenantPlan } from "@/lib/types";
import {
  applyPlanNow,
  countActiveProfessionals,
  firstDueDate,
  professionalsBlocker,
  runBillingMaintenance,
  toAsaasDate,
} from "@/lib/billing";
import { pool } from "@/lib/db";
import { publicApiErrorMessage } from "@/lib/utils";
import {
  AsaasApiError,
  asaasConfig,
  asaasFetch,
  findAsaasCustomerByExternalReference,
} from "@/lib/asaas";
import { z } from "zod";

const SubscribeSchema = z
  .object({
    // Para assinatura recorrente, o Asaas usa BOLETO (que pode ser pago via Pix)
    // ou CREDIT_CARD. PIX direto não é uma forma recorrente suportada pelo Asaas.
    billingType: z.enum(["BOLETO", "CREDIT_CARD"]),
    plan: z.enum(["essencial", "profissional", "equipe"]).optional(),
    billingCycle: z.enum(["monthly", "annual"]).optional(),
  })
  .strict();

function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
}

function checkoutUrlFromResponse(
  data: any,
  environment: "sandbox" | "production",
): string | null {
  if (typeof data?.link === "string" && data.link) return data.link;
  if (!data?.id) return null;
  const host =
    environment === "sandbox" ? "sandbox.asaas.com" : "www.asaas.com";
  return `https://${host}/checkoutSession/show/${encodeURIComponent(data.id)}`;
}

function safeAsaasMessage(err: unknown, fallback: string) {
  if (err instanceof AsaasApiError) {
    const description = err.errors[0]?.description;
    if (description) return description;
  }
  return fallback;
}

async function persistSubscription(
  client: any,
  sql: string,
  values: unknown[],
  tenantId: string,
  plan: import("@/lib/types").TenantPlan,
) {
  await client.query("BEGIN");
  try {
    await client.query(sql, values);
    await applyPlanNow(client, tenantId, plan);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"], { allowBilling: true });
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.billing,
    rateLimitDimensions(
      request,
      { type: "user", value: auth.user.id },
      { type: "tenant", value: auth.user.tenantId },
    ),
  );
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool)
    return NextResponse.json(
      { error: "Não foi possível acessar a cobrança agora. Tente novamente em instantes." },
      { status: 503 },
    );

  const parsed = await parseJson(request, SubscribeSchema);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });

  let environment: "sandbox" | "production";
  try {
    ({ environment } = asaasConfig());
  } catch (err) {
    return NextResponse.json(
      {
        error: safeAsaasMessage(
          err,
          "A integração de pagamentos não está configurada.",
        ),
      },
      { status: 503 },
    );
  }

  try {
    const headerKey = request.headers.get("Idempotency-Key")?.trim();
    if (headerKey && (headerKey.length < 16 || headerKey.length > 128)) {
      return NextResponse.json(
        { error: "Não foi possível iniciar a assinatura. Atualize a página e tente novamente." },
        { status: 400 },
      );
    }

    const client = await pool.connect();
    try {
      await client.query(
        `SELECT pg_advisory_lock(hashtextextended($1::text, 0))`,
        [`billing:${auth.user.tenantId}`],
      );

      const { rows } = await client.query(
        `SELECT t.id, t.name, t.plan, t.subscription_status, t.trial_ends_at,
                t.asaas_customer_id, t.asaas_subscription_id, t.asaas_checkout_id,
                t.billing_cpf_cnpj, t.billing_type, t.contact_phone, t.billing_cycle, t.billing_cycle_preference,
                u.email, u.name AS owner_name
           FROM tenants t
           JOIN tenant_members m ON m.id = $2 AND m.tenant_id = t.id
           JOIN account_users u ON u.id = m.user_id
          WHERE t.id = $1
          LIMIT 1`,
        [auth.user.tenantId, auth.user.id],
      );
      const tenant = rows[0];
      if (!tenant)
        return NextResponse.json(
          { error: "Estabelecimento não encontrado." },
          { status: 404 },
        );

      await runBillingMaintenance(tenant.id);
      const reactivating = tenant.subscription_status === "canceled";
      if (tenant.asaas_subscription_id && !reactivating) {
        return NextResponse.json({
          success: true,
          subscriptionId: tenant.asaas_subscription_id,
          message: "Este estabelecimento já possui uma assinatura registrada.",
        });
      }

      if (!tenant.billing_cpf_cnpj) {
        return NextResponse.json(
          {
            error:
              "Antes de assinar, informe o CPF ou CNPJ do responsável pela cobrança.",
            code: "BILLING_PROFILE_REQUIRED",
            actionUrl: `/painel/${encodeURIComponent(auth.user.tenantSlug)}/plano/dados-cobranca`,
          },
          { status: 422 },
        );
      }

      const chosenPlan = parsed.data.plan ?? tenant.plan;
      if (!isTenantPlan(chosenPlan))
        return NextResponse.json({ error: "Plano inválido." }, { status: 400 });

      const activeProfessionals = await countActiveProfessionals(
        client,
        tenant.id,
      );
      const blocker = professionalsBlocker(chosenPlan, activeProfessionals);
      if (blocker)
        return NextResponse.json({ error: blocker }, { status: 409 });

      const idempotencyKey =
        headerKey ||
        `subscription:${tenant.id}:${parsed.data.billingType}:${chosenPlan}:${tenant.asaas_subscription_id || "first"}`;

      const plan = PLAN_LIMITS[chosenPlan];
      const billingCycle = parsed.data.billingCycle ?? tenant.billing_cycle_preference ?? tenant.billing_cycle ?? "monthly";
      const priceCents = billingCycle === "annual" ? annualPriceCents(chosenPlan) : plan.priceMonthly * 100;
      const providerCycle = billingCycle === "annual" ? "YEARLY" : "MONTHLY";
      const nextDueDate = firstDueDate({
        status: tenant.subscription_status,
        trialEndsAt: tenant.trial_ends_at,
      });

      const existingCustomer = tenant.asaas_customer_id
        ? { id: tenant.asaas_customer_id }
        : await findAsaasCustomerByExternalReference(tenant.id);

      let customerId = existingCustomer?.id as string | undefined;
      if (!customerId) {
        const customerData = await asaasFetch<any>(
          "POST",
          "/customers",
          {
            name: tenant.owner_name || tenant.name,
            cpfCnpj: tenant.billing_cpf_cnpj,
            email: tenant.email,
            mobilePhone: tenant.contact_phone || undefined,
            externalReference: tenant.id,
          },
          `customer:${tenant.id}`,
        );

        if (!customerData?.id)
          throw new Error("O Asaas não retornou o identificador do cliente.");
        customerId = customerData.id;
      }

      // O cartão é coletado em uma página hospedada pelo Asaas. Assim o FolhaAgenda
      // não toca em dados de cartão e o checkout pode criar a assinatura recorrente
      // depois que o pagador conclui a jornada.
      if (parsed.data.billingType === "CREDIT_CARD") {
        const baseUrl = (
          process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
        ).replace(/\/+$/, "");
        const callback = /^https:\/\//i.test(baseUrl)
          ? {
              successUrl: `${baseUrl}/painel/${encodeURIComponent(auth.user.tenantSlug)}/plano/pagamento/sucesso`,
              cancelUrl: `${baseUrl}/painel/${encodeURIComponent(auth.user.tenantSlug)}/plano/pagamento/cancelado`,
              expiredUrl: `${baseUrl}/painel/${encodeURIComponent(auth.user.tenantSlug)}/plano/pagamento/expirado`,
            }
          : undefined;

        const checkout = await asaasFetch<any>(
          "POST",
          "/checkouts",
          {
            billingTypes: ["CREDIT_CARD"],
            chargeTypes: ["RECURRENT"],
            minutesToExpire: 1440,
            externalReference: tenant.id,
            customer: customerId,
            ...(callback ? { callback } : {}),
            items: [
              {
                name: `FolhaAgenda - Plano ${plan.name}`,
                description: `Assinatura mensal do FolhaAgenda - Plano ${plan.name}`,
                quantity: 1,
                value: priceCents / 100,
              },
            ],
            subscription: {
              cycle: providerCycle,
              nextDueDate,
            },
          },
          `checkout:${idempotencyKey}`,
        );

        const checkoutLink = checkoutUrlFromResponse(checkout, environment);
        if (!checkoutLink)
          throw new Error("O Asaas não retornou o link do checkout.");

        await persistSubscription(
          client,
          `UPDATE tenants
              SET asaas_customer_id = $2,
                  asaas_checkout_id = $3,
                  billing_cycle = $4,
                  billing_type = 'CREDIT_CARD',
                  paid_until = NULL,
                  current_period_start = NULL,
                  current_period_end = NULL,
                  past_due_since = NULL,
                  subscription_cancel_at_period_end = false,
                  subscription_cancel_requested_at = NULL,
                  updated_at = NOW()
            WHERE id = $1`,
          [tenant.id, customerId, checkout.id, billingCycle],
          tenant.id,
          chosenPlan,
        );

        return NextResponse.json({
          success: true,
          checkoutUrl: checkoutLink,
          checkoutId: checkout.id,
          firstDueDate: nextDueDate,
          message:
            "Checkout de cartão criado. Conclua o cadastro do cartão na página segura do Asaas. A assinatura só será criada pelo Asaas após a conclusão do checkout.",
        });
      }

      // Assinaturas recorrentes com Pix direto não são suportadas pelo Asaas.
      // O boleto recorrente pode ser pago por Pix através do QR Code exibido na fatura.
      const subscription = await asaasFetch<any>(
        "POST",
        "/subscriptions",
        {
          customer: customerId,
          billingType: "BOLETO",
          value: priceCents / 100,
          cycle: providerCycle,
          nextDueDate,
          description: `FolhaAgenda - Plano ${plan.name}`,
          externalReference: tenant.id,
          callback: /^https:\/\//i.test(appUrl())
            ? {
                successUrl: `${appUrl()}/painel/${encodeURIComponent(auth.user.tenantSlug)}/plano/pagamento/sucesso`,
                cancelUrl: `${appUrl()}/painel/${encodeURIComponent(auth.user.tenantSlug)}/plano/pagamento/cancelado`,
              }
            : undefined,
        },
        `subscription:${idempotencyKey}`,
      );

      if (!subscription?.id)
        throw new Error("O Asaas não retornou o identificador da assinatura.");

      await persistSubscription(
        client,
        `UPDATE tenants
            SET asaas_customer_id = $2,
                asaas_subscription_id = $3,
                asaas_checkout_id = NULL,
                billing_cycle = $4,
                billing_type = 'BOLETO',
                paid_until = NULL,
                current_period_start = NULL,
                current_period_end = NULL,
                past_due_since = NULL,
                subscription_cancel_at_period_end = false,
                subscription_cancel_requested_at = NULL,
                updated_at = NOW()
          WHERE id = $1`,
        [tenant.id, customerId, subscription.id, billingCycle],
        tenant.id,
        chosenPlan,
      );

      let invoiceUrl: string | null =
        subscription.invoiceUrl || subscription.bankSlipUrl || null;
      if (!invoiceUrl) {
        const firstPayment = await asaasFetch<any>(
          "GET",
          `/subscriptions/${encodeURIComponent(subscription.id)}/payments?limit=1`,
        );
        invoiceUrl =
          firstPayment?.data?.[0]?.invoiceUrl ||
          firstPayment?.data?.[0]?.bankSlipUrl ||
          null;
      }

      return NextResponse.json({
        success: true,
        subscriptionId: subscription.id,
        status: subscription.status,
        firstDueDate: nextDueDate,
        invoiceUrl,
        message:
          "Assinatura criada. O pagamento será liberado na fatura do Asaas; o acesso só muda após a confirmação do pagamento pelo webhook.",
      });
    } finally {
      await client
        .query(`SELECT pg_advisory_unlock(hashtextextended($1::text, 0))`, [
          `billing:${auth.user.tenantId}`,
        ])
        .catch(() => {});
      client.release();
    }
  } catch (err) {
    console.error("[billing subscribe]", err);
    return NextResponse.json(
      {
        error: safeAsaasMessage(
          err,
          publicApiErrorMessage(err, "Não foi possível iniciar a assinatura."),
        ),
      },
      {
        status:
          err instanceof AsaasApiError
            ? err.status >= 400 && err.status < 500
              ? 400
              : 502
            : 502,
      },
    );
  }
}
