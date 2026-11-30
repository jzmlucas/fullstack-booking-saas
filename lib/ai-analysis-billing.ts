import type { Pool } from "pg";
import { asaasFetch, findAsaasCustomerByExternalReference } from "./asaas";
import { monthKey } from "./ai-analysis";

// Review the actual account fees and token usage before enabling the checkout.
export const EXTRA_ANALYSIS_PRICE_CENTS = 990;
const paymentIdPattern = /^pay_[A-Za-z0-9_-]{1,146}$/;
const orderRefPattern = /^analysis:([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;

export function safeAsaasInvoiceUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "asaas.com" || url.hostname.endsWith(".asaas.com")) ? url.toString() : null;
  } catch { return null; }
}

export async function createAnalysisPurchase(db: Pool, input: { tenantId: string; userId: string; checkoutKey: string }) {
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(input.checkoutKey)) throw new Error("Chave de compra inválida.");
  const client = await db.connect();
  let order: { id: string; month_key: string; amount_cents: number; status: string; provider_payment_id: string | null; invoice_url: string | null };
  let customerId: string;
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [`analysis-purchase:${input.tenantId}`]);
    const tenant = await client.query<{ id: string; timezone: string; asaas_customer_id: string | null; billing_cpf_cnpj: string | null; name: string; owner_name: string; email: string }>(
      `SELECT t.id, t.timezone, t.asaas_customer_id, t.billing_cpf_cnpj, t.name,
              u.name AS owner_name, u.email
         FROM tenants t JOIN tenant_members m ON m.tenant_id=t.id AND m.user_id=$2 AND m.role='owner' AND m.is_active=true
         JOIN account_users u ON u.id=m.user_id AND u.is_active=true
        WHERE t.id=$1`, [input.tenantId, input.userId]);
    const row = tenant.rows[0];
    if (!row) throw new Error("Estabelecimento não encontrado.");
    const month = monthKey(row.timezone || "America/Sao_Paulo");
    const existing = await client.query<typeof order>(
      `SELECT id, month_key, amount_cents, status, provider_payment_id, invoice_url
         FROM ai_analysis_purchases WHERE tenant_id=$1 AND checkout_key=$2`, [input.tenantId, input.checkoutKey]);
    if (existing.rows[0]) {
      order = existing.rows[0];
      if (order.month_key !== month) throw new Error("Esta compra pertence a outro mês.");
      if (order.provider_payment_id) return { id: order.id, status: order.status, invoiceUrl: order.invoice_url, amountCents: order.amount_cents };
    } else {
      if (!row.billing_cpf_cnpj) throw new Error("Informe o CPF ou CNPJ do responsável na área de cobrança.");
      const inserted = await client.query<typeof order>(
        `INSERT INTO ai_analysis_purchases (tenant_id,month_key,amount_cents,provider,checkout_key,status)
         VALUES ($1,$2,$3,'asaas',$4,'pending')
         RETURNING id,month_key,amount_cents,status,provider_payment_id,invoice_url`,
        [input.tenantId, month, EXTRA_ANALYSIS_PRICE_CENTS, input.checkoutKey]);
      order = inserted.rows[0];
    }
    const customer = row.asaas_customer_id ? { id: row.asaas_customer_id } : await findAsaasCustomerByExternalReference(row.id);
    customerId = customer?.id || "";
    if (!customerId) {
      if (!row.billing_cpf_cnpj) throw new Error("Dados de cobrança ausentes.");
      const created = await asaasFetch<{ id?: string }>("POST", "/customers", {
        name: row.owner_name || row.name, cpfCnpj: row.billing_cpf_cnpj,
        email: row.email, externalReference: row.id,
      }, `analysis-customer:${row.id}`);
      customerId = created.id || "";
      if (!customerId) throw new Error("Asaas não retornou o cliente.");
      await client.query(`UPDATE tenants SET asaas_customer_id=$2 WHERE id=$1 AND asaas_customer_id IS NULL`, [row.id, customerId]);
    }
    const payment = await asaasFetch<{ id?: string; invoiceUrl?: string }>("POST", "/payments", {
      customer: customerId, billingType: "PIX", value: order.amount_cents / 100,
      dueDate: new Date().toISOString().slice(0, 10),
      description: `FolhaAgenda - análise extra de ${month}`,
      externalReference: `analysis:${order.id}`,
    }, `analysis-payment:${order.id}`);
    if (!paymentIdPattern.test(payment.id || "")) throw new Error("Asaas não retornou uma cobrança válida.");
    const invoiceUrl = safeAsaasInvoiceUrl(payment.invoiceUrl);
    await client.query(
      `UPDATE ai_analysis_purchases SET provider_payment_id=COALESCE(provider_payment_id,$3), invoice_url=$4
        WHERE id=$1 AND tenant_id=$2 AND (provider_payment_id IS NULL OR provider_payment_id=$3)`,
      [order.id, input.tenantId, payment.id, invoiceUrl]);
    return { id: order.id, status: "pending", invoiceUrl, amountCents: order.amount_cents };
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [`analysis-purchase:${input.tenantId}`]).catch(() => {});
    client.release();
  }
}

export async function processAnalysisPaymentEvent(db: Pool, event: {
  event: string; payment?: { id?: string; externalReference?: string; value?: number; customer?: string; status?: string }
}): Promise<boolean> {
  const match = orderRefPattern.exec(event.payment?.externalReference || "");
  const payment = event.payment;
  if (!payment || !paymentIdPattern.test(payment.id || "")) return Boolean(match);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query<{ id: string; tenant_id: string; status: string; amount_cents: number; asaas_customer_id: string | null }>(
      `SELECT p.id,p.tenant_id,p.status,p.amount_cents,t.asaas_customer_id
         FROM ai_analysis_purchases p JOIN tenants t ON t.id=p.tenant_id
        WHERE p.provider='asaas' AND
          (($1::uuid IS NOT NULL AND p.id=$1 AND (p.provider_payment_id=$2 OR (p.provider_payment_id IS NULL AND p.status='pending')))
            OR ($1::uuid IS NULL AND p.provider_payment_id=$2))
        FOR UPDATE OF p`, [match?.[1] || null, payment.id]);
    const order = found.rows[0];
    if (!order) { await client.query("COMMIT"); return Boolean(match); }
    if (order && order.asaas_customer_id === payment.customer && Math.round((payment.value || 0) * 100) === order.amount_cents) {
      await client.query(`UPDATE ai_analysis_purchases SET provider_payment_id=$2 WHERE id=$1 AND provider_payment_id IS NULL`, [order.id, payment.id]);
      if (["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(event.event) && ["CONFIRMED", "RECEIVED"].includes(payment.status || "")) {
        await client.query(`UPDATE ai_analysis_purchases SET status='paid',paid_at=COALESCE(paid_at,NOW()) WHERE id=$1 AND status='pending'`, [order.id]);
      } else if (["PAYMENT_REFUNDED", "PAYMENT_DELETED"].includes(event.event)) {
        await client.query(`UPDATE ai_analysis_purchases SET status='refunded' WHERE id=$1 AND status IN ('pending','paid','reserved','consumed')`, [order.id]);
        await client.query(`UPDATE ai_analysis_reports SET status='failed' WHERE purchase_id=$1 AND tenant_id=$2 AND status='pending'`, [order.id, order.tenant_id]);
      }
    }
    await client.query("COMMIT");
    return true;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}
