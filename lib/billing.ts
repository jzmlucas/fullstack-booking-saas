import { pool } from "./db";
import { PLAN_LIMITS, TenantPlan, isTenantPlan } from "./types";
import { BILLING_GRACE_DAYS } from "./billing-access";

/**
 * Regras de cobrança do FolhaAgenda (resumo em docs/planos-e-pagamentos.md).
 *
 * - Teste grátis de 14 dias, sem cartão, com os limites do plano escolhido.
 * - Cobrança mensal recorrente no Asaas (Pix, boleto ou cartão).
 * - Upgrade: vale na hora em que a diferença proporcional é paga.
 * - Downgrade: agendado para o fim do período já pago; nada é devolvido.
 * - Atraso: 7 dias de tolerância (past_due). Depois, suspensão (suspended).
 */

export const GRACE_DAYS = BILLING_GRACE_DAYS;
export const CANCEL_AFTER_DAYS = 30;
/** Menor cobrança avulsa aceita pelo Asaas (R$ 5,00). Abaixo disso o upgrade é liberado sem cobrança. */
export const MIN_PRORATION_CENTS = 500;
export function addBillingMonths(date: Date, months: number): Date { return addMonths(date, months); }
const DAY_MS = 86_400_000;

export type PlanChangeKind = "same" | "upgrade" | "downgrade";

type AsaasPaymentRecord = {
  status?: string | null;
  dueDate?: string | null;
};


export function classifyPlanChange(from: TenantPlan, to: TenantPlan): PlanChangeKind {
  const a = PLAN_LIMITS[from].priceMonthly;
  const b = PLAN_LIMITS[to].priceMonthly;
  if (b === a) return "same";
  return b > a ? "upgrade" : "downgrade";
}

/** Soma meses sem estourar o fim do mês (31/jan + 1 mês = 28/fev, não 3/mar). */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/**
 * Diferença proporcional (em centavos) de um upgrade no meio do período pago.
 * Fração = tempo que falta / duração do período. Nunca negativa.
 */
export function prorationCents(params: {
  from: TenantPlan;
  to: TenantPlan;
  periodStart: Date;
  periodEnd: Date;
  now?: Date;
}): number {
  const now = params.now ?? new Date();
  const total = params.periodEnd.getTime() - params.periodStart.getTime();
  if (!(total > 0)) return 0;
  const remaining = Math.min(Math.max(params.periodEnd.getTime() - now.getTime(), 0), total);
  const diffCents = (PLAN_LIMITS[params.to].priceMonthly - PLAN_LIMITS[params.from].priceMonthly) * 100;
  return Math.max(0, Math.round((diffCents * remaining) / total));
}

/** Data AAAA-MM-DD no fuso de Brasília, formato esperado pelo Asaas. */
export function toAsaasDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Primeiro vencimento: fim do teste se faltarem mais de 24 horas; caso contrário, amanhã. */
export function firstDueDate(params: { status: string; trialEndsAt?: Date | string | null; now?: Date }): string {
  const now = params.now ?? new Date();
  const tomorrow = new Date(now.getTime() + DAY_MS);
  if (params.status === "trialing" && params.trialEndsAt) {
    const trialEnd = new Date(params.trialEndsAt);
    if (trialEnd.getTime() > tomorrow.getTime()) return toAsaasDate(trialEnd);
  }
  return toAsaasDate(tomorrow);
}

export function graceEndsAt(pastDueSince: Date | string | null | undefined): Date | null {
  if (!pastDueSince) return null;
  return new Date(new Date(pastDueSince).getTime() + GRACE_DAYS * DAY_MS);
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

// ---------------------------------------------------------------------------
// Operações de banco. Todas recebem um client já dentro de uma transação.
// ---------------------------------------------------------------------------

export async function countActiveProfessionals(client: any, tenantId: string): Promise<number> {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS count FROM professionals WHERE tenant_id = $1 AND is_active = true`,
    [tenantId]
  );
  return rows[0]?.count ?? 0;
}

/** Mensagem de bloqueio quando o plano de destino comporta menos profissionais do que há ativos. */
export function professionalsBlocker(target: TenantPlan, activeProfessionals: number): string | null {
  const max = PLAN_LIMITS[target].maxProfessionals;
  if (activeProfessionals <= max) return null;
  const excess = activeProfessionals - max;
  return `O plano ${PLAN_LIMITS[target].name} comporta ${max} profissional(is) e você tem ${activeProfessionals} ativo(s). Desative ${excess} para mudar.`;
}

export async function clearPendingPlan(client: any, tenantId: string): Promise<void> {
  await client.query(
    `UPDATE tenants
        SET pending_plan = NULL, pending_plan_kind = NULL, pending_plan_effective_at = NULL,
            pending_plan_payment_id = NULL, pending_plan_amount_cents = NULL,
            pending_plan_invoice_url = NULL, updated_at = NOW()
      WHERE id = $1`,
    [tenantId]
  );
}

/**
 * Troca o plano agora e leva o novo limite de WhatsApp para o ciclo em andamento.
 * O consumo já realizado é preservado; só o teto muda.
 */
export async function applyPlanNow(client: any, tenantId: string, plan: TenantPlan): Promise<void> {
  if (!isTenantPlan(plan)) throw new Error("Plano inválido.");
  await client.query(`UPDATE tenants SET plan = $2, updated_at = NOW() WHERE id = $1`, [tenantId, plan]);
  await clearPendingPlan(client, tenantId);
  await client.query(
    `UPDATE whatsapp_message_cycles c
        SET plan_code = $2, limit_messages = p.monthly_message_limit, updated_at = NOW()
       FROM whatsapp_plans p
      WHERE p.code = $2
        AND c.id = (SELECT id FROM whatsapp_message_cycles WHERE tenant_id = $1 ORDER BY cycle_started_at DESC LIMIT 1)
        AND c.cycle_ends_at > NOW()`,
    [tenantId, plan]
  );
}


/**
 * Avança o período de cobrança corrente (e o ciclo de WhatsApp, que o acompanha) quando
 * o período pago seguinte já começou. Idempotente.
 */
export async function rollBillingPeriod(client: any, tenantId: string): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const { rows } = await client.query(
      `SELECT current_period_end, paid_until FROM tenants WHERE id = $1 FOR UPDATE`,
      [tenantId]
    );
    const row = rows[0];
    if (!row?.paid_until) return;
    const now = new Date();
    const paidUntil = new Date(row.paid_until);
    const currentEnd = row.current_period_end ? new Date(row.current_period_end) : null;
    let start: Date;
    let end: Date;
    if (!currentEnd) {
      start = addMonths(paidUntil, -1);
      end = paidUntil;
      if (start.getTime() > now.getTime()) return; // pagou antes do primeiro vencimento
    } else {
      if (currentEnd.getTime() > now.getTime()) return; // período corrente ainda em andamento
      if (paidUntil.getTime() <= currentEnd.getTime()) return; // próximo período não foi pago
      start = currentEnd;
      end = addMonths(start, (await client.query(`SELECT billing_cycle FROM tenants WHERE id=$1`, [tenantId])).rows[0]?.billing_cycle === "annual" ? 12 : 1);
    }
    await client.query(
      `UPDATE tenants
          SET current_period_start = $2, current_period_end = $3,
              cycle_started_at = $2, cycle_ends_at = $3, updated_at = NOW()
        WHERE id = $1`,
      [tenantId, start.toISOString(), end.toISOString()]
    );
  }
}


/**
 * Reconcilia o estado local com o Asaas. Webhooks continuam sendo o caminho rápido,
 * mas esta rotina corrige divergências quando um webhook é perdido ou chega fora de ordem.
 */
export async function reconcileBillingSubscriptions(limit = 100): Promise<{ checked: number; repaired: number; failed: number }> {
  if (!pool) return { checked: 0, repaired: 0, failed: 0 };
  const { asaasFetch } = await import("./asaas");
  const { rows } = await pool.query(
    `SELECT id, asaas_subscription_id, subscription_status, trial_ends_at, paid_until,
            current_period_end, past_due_since, subscription_cancel_at_period_end
       FROM tenants
      WHERE asaas_subscription_id IS NOT NULL
      ORDER BY updated_at ASC
      LIMIT $1`,
    [limit]
  );

  let repaired = 0;
  let failed = 0;
  for (const tenant of rows) {
    try {
      const subscription = await asaasFetch<any>(
        "GET",
        `/subscriptions/${encodeURIComponent(tenant.asaas_subscription_id)}`
      );
      const payments = await asaasFetch<any>(
        "GET",
        `/subscriptions/${encodeURIComponent(tenant.asaas_subscription_id)}/payments?limit=20`
      ).catch(() => ({ data: [] }));
      const paymentRows: AsaasPaymentRecord[] = Array.isArray(payments?.data) ? payments.data : [];
      const paidPayments = paymentRows.filter((payment) => ["RECEIVED", "CONFIRMED"].includes(String(payment?.status || "").toUpperCase()));
      const overduePayments = paymentRows.filter((payment) => String(payment?.status || "").toUpperCase() === "OVERDUE");
      const paidUntilCandidates = paidPayments
        .map((payment) => payment?.dueDate ? addMonths(new Date(`${payment.dueDate}T00:00:00-03:00`), 1) : null)
        .filter((date: Date | null): date is Date => Boolean(date && !Number.isNaN(date.getTime())));
      const paidUntil = paidUntilCandidates.sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
      const overdueSince = overduePayments
        .map((payment) => payment?.dueDate ? new Date(`${payment.dueDate}T00:00:00-03:00`) : null)
        .filter((date: Date | null): date is Date => Boolean(date && !Number.isNaN(date.getTime())))
        .sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
      const providerStatus = String(subscription?.status || "").toUpperCase();
      const nextStatus = paidUntil && paidUntil.getTime() > Date.now()
        ? "active"
        : overdueSince
          ? "past_due"
          : ["INACTIVE", "EXPIRED", "DELETED"].includes(providerStatus)
            ? "canceled"
            : tenant.subscription_status;

      const result = await pool.query(
        `UPDATE tenants
            SET subscription_status = $2,
                paid_until = CASE WHEN $3::timestamptz IS NULL THEN paid_until ELSE GREATEST(COALESCE(paid_until, $3::timestamptz), $3::timestamptz) END,
                past_due_since = CASE WHEN $4::timestamptz IS NOT NULL THEN LEAST(COALESCE(past_due_since, $4::timestamptz), $4::timestamptz) ELSE NULL END,
                updated_at = NOW()
          WHERE id = $1
            AND (subscription_status, COALESCE(paid_until, 'epoch'::timestamptz), COALESCE(past_due_since, 'epoch'::timestamptz))
                IS DISTINCT FROM ($2, COALESCE($3::timestamptz, 'epoch'::timestamptz), COALESCE($4::timestamptz, 'epoch'::timestamptz))`,
        [tenant.id, nextStatus, paidUntil?.toISOString() ?? null, overdueSince?.toISOString() ?? null]
      );
      if ((result.rowCount ?? 0) > 0) repaired++;
    } catch (error) {
      failed++;
      console.error(`[billing-reconcile] ${tenant.id}`, error);
    }
  }
  return { checked: rows.length, repaired, failed };
}

/**
 * Rotina idempotente, chamada pelo worker a cada minuto e ao abrir a tela de plano:
 *  0. avança o período de cobrança de quem já pagou o próximo mês;
 *  1. aplica downgrades cujo período pago terminou (se ainda couber nos profissionais ativos);
 *  2. suspende quem passou da tolerância de atraso.
 */
export async function runBillingMaintenance(tenantId?: string): Promise<{ downgraded: number; suspended: number; canceled: number }> {
  if (!pool) return { downgraded: 0, suspended: 0, canceled: 0 };
  const { asaasFetch } = await import("./asaas");
  const client = await pool.connect();
  let downgraded = 0;
  let suspended = 0;
  let canceled = 0;
  try {
    await client.query("BEGIN");
    const params: string[] = tenantId ? [tenantId] : [];
    const { rows: toRoll } = await client.query(
      `SELECT id FROM tenants
        WHERE paid_until IS NOT NULL
          AND (current_period_end IS NULL OR current_period_end <= NOW())
          ${tenantId ? "AND id = $1" : ""}`,
      params
    );
    for (const row of toRoll) await rollBillingPeriod(client, row.id);

    const { rows: due } = await client.query(
      `SELECT id, pending_plan FROM tenants
        WHERE pending_plan_kind = 'downgrade'
          AND pending_plan_effective_at <= NOW()
          ${tenantId ? "AND id = $1" : ""}
        FOR UPDATE SKIP LOCKED`,
      params
    );
    for (const row of due) {
      const target = row.pending_plan as TenantPlan;
      const count = await countActiveProfessionals(client, row.id);
      if (isTenantPlan(target) && count <= PLAN_LIMITS[target].maxProfessionals) {
        await applyPlanNow(client, row.id, target);
        downgraded++;
      } else {
        // Ainda há profissionais demais para o plano menor: o downgrade é descartado
        // e o estabelecimento continua no plano atual (já pago) até pedir de novo.
        await clearPendingPlan(client, row.id);
      }
    }
    // Trial sem assinatura não pode permanecer ativo indefinidamente.
    // Se o estabelecimento chegou ao fim dos 14 dias sem iniciar uma assinatura,
    // ele é cancelado e a página pública deixa de aceitar novos agendamentos.
    await client.query(
      `UPDATE tenants
          SET subscription_status = 'canceled',
              subscription_canceled_at = COALESCE(subscription_canceled_at, NOW()),
              updated_at = NOW()
        WHERE subscription_status = 'trialing'
          AND (promotional_access_until IS NULL OR promotional_access_until <= NOW())
          AND trial_ends_at IS NOT NULL
          AND trial_ends_at <= NOW()
          AND asaas_subscription_id IS NULL
          ${tenantId ? "AND id = $1" : ""}`,
      tenantId ? [tenantId] : []
    );

    const { rowCount } = await client.query(
      `UPDATE tenants
          SET subscription_status = 'suspended',
              suspended_at = COALESCE(suspended_at, NOW()),
              updated_at = NOW()
        WHERE subscription_status = 'past_due'
          AND (promotional_access_until IS NULL OR promotional_access_until <= NOW())
          AND past_due_since IS NOT NULL
          AND past_due_since <= NOW() - ($1::int * INTERVAL '1 day')
          ${tenantId ? "AND id = $2" : ""}`,
      tenantId ? [GRACE_DAYS, tenantId] : [GRACE_DAYS]
    );
    suspended = rowCount ?? 0;

    // Inadimplência prolongada: depois de 30 dias desde o primeiro atraso,
    // encerra a assinatura local. A assinatura do Asaas também é encerrada
    // para impedir novas cobranças recorrentes.
    const { rows: longOverdue } = await client.query(
      `SELECT id, asaas_subscription_id
         FROM tenants
        WHERE subscription_status = 'suspended'
          AND (promotional_access_until IS NULL OR promotional_access_until <= NOW())
          AND COALESCE(suspended_at, past_due_since) <= NOW() - ($1::int * INTERVAL '1 day')
          ${tenantId ? "AND id = $2" : ""}
        FOR UPDATE`,
      tenantId ? [CANCEL_AFTER_DAYS - GRACE_DAYS, tenantId] : [CANCEL_AFTER_DAYS - GRACE_DAYS]
    );
    for (const row of longOverdue) {
      if (row.asaas_subscription_id) {
        await asaasFetch("DELETE", `/subscriptions/${encodeURIComponent(row.asaas_subscription_id)}`);
      }
      await client.query(
        `UPDATE tenants
            SET subscription_status = 'canceled',
                asaas_subscription_id = NULL,
                subscription_canceled_at = NOW(),
                updated_at = NOW()
          WHERE id = $1`,
        [row.id]
      );
      canceled++;
    }

    // Cancelamento solicitado pelo dono: o Asaas já foi encerrado, mas o
    // estabelecimento conserva o acesso até o fim do período pago.
    const { rowCount: canceledCount } = await client.query(
      `UPDATE tenants
          SET subscription_status = 'canceled',
              asaas_subscription_id = NULL,
              subscription_cancel_at_period_end = false,
              subscription_cancel_requested_at = NULL,
              past_due_since = NULL,
              updated_at = NOW()
        WHERE subscription_cancel_at_period_end = true
          AND (promotional_access_until IS NULL OR promotional_access_until <= NOW())
          AND current_period_end IS NOT NULL
          AND current_period_end <= NOW()
          ${tenantId ? "AND id = $1" : ""}`,
      tenantId ? [tenantId] : []
    );
    canceled = canceledCount ?? 0;

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { downgraded, suspended, canceled };
}
