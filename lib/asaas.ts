import { createHash } from "node:crypto";
import { pool, db } from "./db";
import { SubscriptionStatus, PLAN_LIMITS, TenantPlan, isTenantPlan } from "./types";
import { addMonths, applyPlanNow, clearPendingPlan, rollBillingPeriod } from "./billing";

// ---------------------------------------------------------------------------
// Cliente HTTP mínimo do Asaas
// ---------------------------------------------------------------------------

export class AsaasNotConfiguredError extends Error {
  constructor() {
    super("A conta de pagamentos ainda não foi configurada.");
    this.name = "AsaasNotConfiguredError";
  }
}

export class AsaasApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly endpoint: string,
    public readonly errors: Array<{ code?: string; description?: string }> = [],
  ) {
    super(errors[0]?.description || `Asaas respondeu ${status}.`);
    this.name = "AsaasApiError";
  }
}

/**
 * O Asaas aceita no máximo 48 caracteres no header Idempotency-Key.
 *
 * Chaves internas podem conter IDs de tenant/planos e ultrapassar esse limite.
 * Mantemos chaves curtas intactas para facilitar diagnóstico; chaves longas
 * são reduzidas de forma determinística para preservar a idempotência.
 */
export function normalizeAsaasIdempotencyKey(key: string): string {
  const normalized = key.trim();
  if (!normalized) return normalized;
  if (normalized.length <= 48) return normalized;

  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 35);
  const prefix = normalized.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 12);
  return `${prefix}-${digest}`.slice(0, 48);
}

export function asaasConfig(): { apiKey: string; baseUrl: string; environment: "sandbox" | "production" } {
  const apiKey = process.env.ASAAS_API_KEY?.trim();
  const baseUrl = (process.env.ASAAS_BASE_URL || "https://api.asaas.com/v3").replace(/\/+$/, "");
  if (!apiKey || apiKey.startsWith("mock_")) throw new AsaasNotConfiguredError();

  const sandbox = /api-sandbox\.asaas\.com/i.test(baseUrl);
  const production = /api\.asaas\.com/i.test(baseUrl) && !sandbox;
  const testMode = process.env.ASAAS_TEST_MODE === "true" && /^http:\/\/127\.0\.0\.1:\d+$/i.test(baseUrl);
  if (!sandbox && !production && !testMode) throw new Error("ASAAS_BASE_URL inválida.");
  if (testMode) return { apiKey, baseUrl, environment: "sandbox" };
  if (sandbox && !apiKey.startsWith("$aact_hmlg_")) {
    throw new Error("A chave do Asaas não pertence ao ambiente Sandbox configurado.");
  }
  if (production && !apiKey.startsWith("$aact_prod_")) {
    throw new Error("A chave do Asaas não pertence ao ambiente de Produção configurado.");
  }

  return { apiKey, baseUrl, environment: sandbox ? "sandbox" : "production" };
}

export async function asaasFetch<T = any>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  idempotencyKey?: string,
): Promise<T> {
  const { apiKey, baseUrl } = asaasConfig();
  const normalizedIdempotencyKey = idempotencyKey
    ? normalizeAsaasIdempotencyKey(idempotencyKey)
    : undefined;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      access_token: apiKey,
      "User-Agent": "FolhaAgenda/1.0",
      ...(normalizedIdempotencyKey ? { "Idempotency-Key": normalizedIdempotencyKey } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    // Mutating Asaas operations can legitimately take longer than a normal API read.
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errors = Array.isArray(data?.errors) ? data.errors : [];
    console.error("[asaas]", JSON.stringify({
      method,
      path,
      status: response.status,
      errors: errors.slice(0, 3),
    }));
    throw new AsaasApiError(response.status, path, errors);
  }
  return data as T;
}

export function asaasCardSubscriptionUpdatesEnabled(): boolean {
  return process.env.ASAAS_CREDIT_CARD_TOKENIZATION_ENABLED === "true";
}

export async function findAsaasCustomerByExternalReference(externalReference: string): Promise<any | null> {
  const query = new URLSearchParams({
    externalReference,
    limit: "1",
    offset: "0",
  });
  const data = await asaasFetch<any>("GET", `/customers?${query.toString()}`);
  return Array.isArray(data?.data) && data.data.length ? data.data[0] : null;
}

/** Muda o valor das próximas cobranças da assinatura (inclusive a que já foi gerada e está pendente). */
export async function asaasSetSubscriptionValue(subscriptionId: string, plan: TenantPlan): Promise<void> {
  await asaasFetch("PUT", `/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    value: PLAN_LIMITS[plan].priceMonthly,
    description: `FolhaAgenda - Plano ${PLAN_LIMITS[plan].name}`,
    updatePendingPayments: true,
  });
}

// ---------------------------------------------------------------------------
// Webhook
// ---------------------------------------------------------------------------

export interface AsaasWebhookPayload {
  id?: string;
  event:
    | "PAYMENT_CREATED"
    | "PAYMENT_UPDATED"
    | "PAYMENT_CONFIRMED"
    | "PAYMENT_RECEIVED"
    | "PAYMENT_OVERDUE"
    | "PAYMENT_DELETED"
    | "PAYMENT_REFUNDED"
    | "SUBSCRIPTION_CREATED"
    | "SUBSCRIPTION_UPDATED"
    | "SUBSCRIPTION_INACTIVATED"
    | "SUBSCRIPTION_DELETED"
    | "CHECKOUT_CREATED"
    | "CHECKOUT_PAID"
    | "CHECKOUT_CANCELED"
    | "CHECKOUT_EXPIRED";
  payment?: {
    id: string;
    subscription?: string;
    customer?: string;
    value: number;
    status: string;
    dueDate?: string;
    billingType: "PIX" | "BOLETO" | "CREDIT_CARD";
    externalReference?: string;
  };
  subscription?: {
    id: string;
    customer: string;
    status: string;
    value: number;
    billingType?: string;
    externalReference?: string;
  };
  checkout?: {
    id: string;
    status: string;
    customer?: string;
    externalReference?: string;
  };
}

const PAID_EVENTS = new Set(["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"]);

/** Interpreta "AAAA-MM-DD" como o início desse dia em Brasília (vencimento = o dia começou). */
function parseDueDate(dueDate: string | undefined): Date {
  if (dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return new Date(`${dueDate}T00:00:00-03:00`);
  return new Date();
}

export async function processAsaasWebhook(
  eventId: string,
  payload: AsaasWebhookPayload
): Promise<{ success: boolean; message: string }> {
  if (!eventId || !payload?.event) throw new Error("Evento Asaas inválido.");
  const subId = payload.payment?.subscription || payload.subscription?.id;
  const custId = payload.payment?.customer || payload.subscription?.customer;
  const paymentId = payload.payment?.id;
  const checkoutId = payload.checkout?.id;

  if (!pool) return processInMemory(eventId, payload, subId, custId);

  const lookupParams: string[] = [];
  const conditions: string[] = [];
  if (subId) {
    lookupParams.push(subId);
    conditions.push(`asaas_subscription_id = $${lookupParams.length}`);
  }
  if (paymentId) {
    lookupParams.push(paymentId);
    conditions.push(`pending_plan_payment_id = $${lookupParams.length}`);
  }
  if (checkoutId) {
    lookupParams.push(checkoutId);
    conditions.push(`asaas_checkout_id = $${lookupParams.length}`);
  }
  const externalReference = payload.subscription?.externalReference || payload.payment?.externalReference;
  // A new card subscription can arrive before its ID is stored. Restrict fallback
  // to an awaiting checkout, never another existing subscription of the customer.
  if (subId && custId && ["SUBSCRIPTION_CREATED", "PAYMENT_CREATED", "PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(payload.event)) {
    lookupParams.push(custId);
    const customerParam = lookupParams.length;
    if (externalReference && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(externalReference)) {
      lookupParams.push(externalReference);
      conditions.push(`(id = $${lookupParams.length}::uuid AND asaas_customer_id = $${customerParam} AND asaas_subscription_id IS NULL AND asaas_checkout_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tenants known WHERE known.asaas_subscription_id = $1))`);
    } else {
      conditions.push(`(asaas_customer_id = $${customerParam} AND asaas_subscription_id IS NULL AND asaas_checkout_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM tenants known WHERE known.asaas_subscription_id = $1))`);
    }
  }
  if (!conditions.length) throw new Error("Evento Asaas não identifica uma assinatura, pagamento ou checkout específico.");
  const lookupSql = `SELECT id, plan, subscription_status, asaas_subscription_id, asaas_checkout_id, current_period_end,
                            pending_plan, pending_plan_kind, pending_plan_payment_id,
                            subscription_cancel_at_period_end
                       FROM tenants WHERE ${conditions.join(" OR ")} LIMIT 2`;

  // O pagamento da diferença de um upgrade exige mudar o valor da assinatura no Asaas ANTES
  // de gravar o evento como processado. Se a chamada falhar, o webhook falha e o Asaas reenvia.
  if (PAID_EVENTS.has(payload.event) && paymentId) {
    const { rows } = await pool.query(lookupSql, lookupParams);
    if (rows.length > 1) throw new Error("Evento Asaas ambíguo: nenhuma unidade foi alterada.");
    const pre = rows[0];
    if (pre && pre.pending_plan_kind === "upgrade" && pre.pending_plan_payment_id === paymentId && pre.asaas_subscription_id && isTenantPlan(pre.pending_plan)) {
      await asaasSetSubscriptionValue(pre.asaas_subscription_id, pre.pending_plan);
    }
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`asaas-event:${eventId}`]);
    const existing = await client.query(`SELECT id FROM billing_events WHERE id = $1 FOR UPDATE`, [eventId]);
    if (existing.rows[0]) {
      await client.query("COMMIT");
      return { success: true, message: "Evento já processado anteriormente." };
    }

    const { rows } = await client.query(`${lookupSql} FOR UPDATE`, lookupParams);
    if (rows.length > 1) throw new Error("Evento Asaas ambíguo: nenhuma unidade foi alterada.");
    const tenant = rows[0];
    if (!tenant) {
      await client.query(
        `INSERT INTO billing_events (id, tenant_id, event_type, payload, processed_at)
         VALUES ($1, NULL, $2, $3, NOW())`,
        [eventId, payload.event, JSON.stringify(payload)]
      );
      await client.query("COMMIT");
      return { success: true, message: "Evento recebido, mas nenhuma assinatura correspondente foi encontrada. Evento ignorado com segurança." };
    }

    if (subId && !tenant.asaas_subscription_id && tenant.asaas_checkout_id) {
      await client.query(`UPDATE tenants SET asaas_subscription_id=$2,updated_at=now() WHERE id=$1`, [tenant.id,subId]);
      tenant.asaas_subscription_id=subId;
    }
    const isPlanChangePayment = Boolean(paymentId && tenant.pending_plan_payment_id === paymentId);
    // Cobrança avulsa que não é da assinatura nem do upgrade não altera o status da conta.
    const isSubscriptionPayment = Boolean(payload.payment?.subscription);

    switch (payload.event) {
      case "PAYMENT_CONFIRMED":
      case "PAYMENT_RECEIVED": {
        if (isPlanChangePayment && isTenantPlan(tenant.pending_plan)) {
          await applyPlanNow(client, tenant.id, tenant.pending_plan);
        } else if (isSubscriptionPayment) {
          await registerSubscriptionPayment(client, tenant, payload);
        }
        break;
      }
      case "PAYMENT_OVERDUE": {
        if (isPlanChangePayment) {
          // Upgrade não pago: restaura o valor recorrente do plano atual antes
          // de descartar a solicitação. Sem isso, o banco ficaria no plano atual
          // enquanto o Asaas cobraria o valor do upgrade na próxima mensalidade.
          if (tenant.pending_plan_kind === "upgrade" && tenant.asaas_subscription_id && isTenantPlan(tenant.plan)) {
            await asaasSetSubscriptionValue(tenant.asaas_subscription_id, tenant.plan);
          }
          await clearPendingPlan(client, tenant.id);
        } else if (isSubscriptionPayment && ["trialing", "active"].includes(tenant.subscription_status)) {
          await client.query(
            `UPDATE tenants
                SET subscription_status = 'past_due',
                    past_due_since = COALESCE(past_due_since, NOW()),
                    updated_at = NOW()
              WHERE id = $1`,
            [tenant.id]
          );
        }
        break;
      }
      case "PAYMENT_DELETED":
      case "PAYMENT_REFUNDED": {
        if (isPlanChangePayment) {
          if (tenant.pending_plan_kind === "upgrade" && tenant.asaas_subscription_id && isTenantPlan(tenant.plan)) {
            await asaasSetSubscriptionValue(tenant.asaas_subscription_id, tenant.plan);
          }
          await clearPendingPlan(client, tenant.id);
        }
        break;
      }
      case "SUBSCRIPTION_DELETED":
      case "SUBSCRIPTION_INACTIVATED": {
        await cancelSubscription(client, tenant.id);
        break;
      }
      case "SUBSCRIPTION_UPDATED": {
        const status = String(payload.subscription?.status || "").toUpperCase();
        if (["EXPIRED", "INACTIVE", "DELETED"].includes(status)) await cancelSubscription(client, tenant.id);
        break;
      }
      // SUBSCRIPTION_CREATED e PAYMENT_CREATED/UPDATED: nada a fazer. A conta só vira
      // "active" quando um pagamento é confirmado, nunca apenas porque a assinatura existe.
      default:
        break;
    }

    await client.query(
      `INSERT INTO billing_events (id, tenant_id, event_type, payload, processed_at)
       VALUES ($1,$2,$3,$4,NOW())`,
      [eventId, tenant.id, payload.event, JSON.stringify(payload)]
    );

    await client.query("COMMIT");
    return { success: true, message: `Webhook processado: ${payload.event}.` };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function cancelSubscription(client: any, tenantId: string) {
  const { rows } = await client.query(
    `SELECT subscription_cancel_at_period_end, current_period_end
       FROM tenants WHERE id = $1 FOR UPDATE`,
    [tenantId]
  );
  const row = rows[0];
  const keepAccess =
    Boolean(row?.subscription_cancel_at_period_end) &&
    row?.current_period_end &&
    new Date(row.current_period_end).getTime() > Date.now();

  await client.query(
    `UPDATE tenants
        SET subscription_status = CASE WHEN $2 THEN subscription_status ELSE 'canceled' END,
            asaas_subscription_id = CASE WHEN $2 THEN asaas_subscription_id ELSE NULL END,
            subscription_cancel_at_period_end = CASE WHEN $2 THEN true ELSE false END,
            past_due_since = NULL,
            updated_at = NOW()
      WHERE id = $1`,
    [tenantId, Boolean(keepAccess)]
  );
  await clearPendingPlan(client, tenantId);
}

/**
 * Pagamento da mensalidade confirmado: reativa a conta, encerra a contagem de atraso e
 * registra até quando está pago (vencimento + 1 mês). O período corrente e o ciclo de
 * WhatsApp avançam em rollBillingPeriod, só quando o período realmente começa; assim, quem
 * paga o Pix antes do vencimento não ganha cota nova antes da hora.
 * Eventos repetidos (CONFIRMED e depois RECEIVED) não avançam nada duas vezes.
 */
async function registerSubscriptionPayment(client: any, tenant: any, payload: AsaasWebhookPayload) {
  const billingCycle = (await client.query(`SELECT billing_cycle FROM tenants WHERE id=$1`, [tenant.id])).rows[0]?.billing_cycle as string | undefined;
  const months = billingCycle === "annual" ? 12 : 1;
  const periodStart = parseDueDate(payload.payment?.dueDate);
  const periodEnd = addMonths(periodStart, months);
  const paymentId = payload.payment?.id;
  if (paymentId) await client.query(`INSERT INTO billing_charge_periods(tenant_id,provider_payment_id,plan,billing_cycle,amount_cents,period_start,period_end) SELECT id,$2,plan,$3,round(($4::numeric)*100)::int,$5,$6 FROM tenants WHERE id=$1 ON CONFLICT(provider_payment_id) DO NOTHING`, [tenant.id,paymentId,billingCycle || "monthly",payload.payment?.value || 0,periodStart.toISOString(),periodEnd.toISOString()]);
  await client.query(
    `UPDATE tenants
        SET subscription_status = 'active',
            past_due_since = NULL,
            billing_type = COALESCE(billing_type, $2),
            paid_until = GREATEST(COALESCE(paid_until, $3::timestamptz), $3::timestamptz),
            subscription_started_at = COALESCE(subscription_started_at, NOW()),
            updated_at = NOW()
      WHERE id = $1`,
    [tenant.id, payload.payment?.billingType ?? null, periodEnd.toISOString()]
  );
  await rollBillingPeriod(client, tenant.id);
}

// Caminho sem PostgreSQL (somente desenvolvimento local com o banco em memória).
function processInMemory(
  eventId: string,
  payload: AsaasWebhookPayload,
  subId?: string,
  custId?: string
): { success: boolean; message: string } {
  if (db.billingEvents.find((e) => e.id === eventId)) return { success: true, message: "Evento já processado anteriormente." };
  const tenant = db.tenants.find(
    (t) => Boolean(subId && t.asaas_subscription_id === subId) || Boolean(custId && t.asaas_customer_id === custId)
  );
  if (!tenant) return { success: true, message: "Evento recebido, mas nenhuma assinatura correspondente foi encontrada. Evento ignorado com segurança." };
  let status: SubscriptionStatus | null = null;
  if (PAID_EVENTS.has(payload.event) && payload.payment?.subscription) status = "active";
  else if (payload.event === "PAYMENT_OVERDUE" && payload.payment?.subscription) status = "past_due";
  else if (payload.event === "SUBSCRIPTION_DELETED" || payload.event === "SUBSCRIPTION_INACTIVATED") status = "canceled";
  if (status) tenant.subscription_status = status;
  db.billingEvents.push({
    id: eventId,
    tenant_id: tenant.id,
    event_type: payload.event,
    payload,
    processed_at: new Date().toISOString(),
  });
  return { success: true, message: `Webhook processado: ${payload.event}.` };
}
