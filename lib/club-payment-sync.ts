import type { Pool } from "pg";

export type ClubProviderPayment = {
  id?: string;
  subscription?: string | null;
  dueDate?: string | null;
  value?: number;
  billingType?: string | null;
  status?: string;
  invoiceUrl?: string;
  bankSlipUrl?: string;
};

function addMonths(dateKey: string, months: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1, 12));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}

/** Registers a provider charge under the matching tenant subscription before status settlement. */
export async function syncClubProviderPayment(pool: Pool, tenantId: string, payment: ClubProviderPayment, provider: 'asaas' | 'mercadopago' = 'asaas') {
  if (!payment.subscription) return { matched: false } as const;
  if (!payment.id || !(provider === 'asaas' ? /^pay_[A-Za-z0-9_-]{1,146}$/.test(payment.id) : /^[0-9]{1,150}$/.test(payment.id)) ||
      !(provider === 'asaas' ? /^sub_[A-Za-z0-9_-]{1,146}$/.test(payment.subscription) : /^(?:[0-9a-f-]{36}|[A-Za-z0-9_-]{12,150})$/i.test(payment.subscription))) throw new Error("Invalid club payment identity");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const subscription = await client.query(`SELECT s.id,p.price_cents,p.cycle_months,pp.price_cents AS pending_price_cents,pp.cycle_months AS pending_cycle_months
      FROM club_subscriptions s JOIN club_plans p ON p.tenant_id=s.tenant_id AND p.id=s.plan_id
      LEFT JOIN club_plans pp ON pp.tenant_id=s.tenant_id AND pp.id=s.pending_plan_id
      WHERE s.tenant_id=$1 AND s.payment_provider=$3 AND (CASE WHEN $3='asaas' THEN s.asaas_subscription_id ELSE s.provider_subscription_id END)=$2 FOR SHARE OF s`, [tenantId, payment.subscription, provider]);
    if (!subscription.rowCount) { await client.query("ROLLBACK"); return { matched: false } as const; }
    const sub = subscription.rows[0];
    const dueDate = payment.dueDate;
    if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        new Date(dueDate + "T12:00:00Z").toISOString().slice(0, 10) !== dueDate) throw new Error("Invalid club payment due date");
    if (typeof payment.value !== "number" || !Number.isFinite(payment.value) || payment.value < 0) throw new Error("Invalid club payment amount");
    const amountCents = Math.round(payment.value * 100);
    if (Math.abs(payment.value * 100 - amountCents) > 0.001) throw new Error("Invalid club payment precision");
    const usesPendingPlan = sub.pending_price_cents != null && amountCents === Number(sub.pending_price_cents);
    if (amountCents !== Number(sub.price_cents) && !usesPendingPlan) throw new Error("Club payment amount differs from plan");
    const endsAt = addMonths(dueDate, Number(usesPendingPlan ? sub.pending_cycle_months : sub.cycle_months));
    const cycle = await client.query(`INSERT INTO club_billing_cycles(tenant_id,subscription_id,starts_at,ends_at)
      SELECT $1,$2,($3::date::timestamp AT TIME ZONE COALESCE(t.timezone,'America/Sao_Paulo')),($4::date::timestamp AT TIME ZONE COALESCE(t.timezone,'America/Sao_Paulo'))
      FROM tenants t WHERE t.id=$1
      ON CONFLICT (tenant_id,subscription_id,starts_at) DO UPDATE SET starts_at=EXCLUDED.starts_at
      RETURNING id,ends_at`, [tenantId, sub.id, dueDate, endsAt]);
    if (!cycle.rowCount) throw new Error("Club billing cycle missing");
    const cycleId = cycle.rows[0].id;
    const existing = await client.query(`SELECT id,billing_cycle_id,amount_cents FROM club_payments
      WHERE tenant_id=$1 AND provider=$3 AND provider_payment_id=$2 FOR UPDATE`, [tenantId, payment.id, provider]);
    if (existing.rowCount && (existing.rows[0].billing_cycle_id !== cycleId || Number(existing.rows[0].amount_cents) !== amountCents))
      throw new Error("Club payment mapping conflict");
    if (!existing.rowCount) {
      const inserted = await client.query(`INSERT INTO club_payments
        (tenant_id,billing_cycle_id,provider,provider_payment_id,provider_subscription_id,amount_cents,due_date,billing_type,status)
        VALUES($1,$2,$8,$3,$4,$5,$6,$7,'pending')
        ON CONFLICT (tenant_id,provider,provider_payment_id) DO NOTHING RETURNING id`,
        [tenantId, cycleId, payment.id, payment.subscription, amountCents, dueDate,
          ["PIX", "BOLETO", "CREDIT_CARD"].includes(payment.billingType || "") ? payment.billingType : null, provider]);
      if (!inserted.rowCount) {
        const concurrent = await client.query(`SELECT billing_cycle_id,amount_cents FROM club_payments
          WHERE tenant_id=$1 AND provider=$3 AND provider_payment_id=$2`, [tenantId, payment.id, provider]);
        if (concurrent.rows[0]?.billing_cycle_id !== cycleId || Number(concurrent.rows[0]?.amount_cents) !== amountCents)
          throw new Error("Club payment mapping conflict");
      }
    }
    await client.query("COMMIT");
    return { matched: true, subscriptionId: sub.id } as const;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}
