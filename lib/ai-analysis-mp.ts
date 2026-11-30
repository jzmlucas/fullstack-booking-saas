import type { Pool } from "pg";
import { monthKey } from "./ai-analysis";

export const ANALYSIS_PRICE_CENTS = 1999;
const mpBase = "https://api.mercadopago.com";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type MpPayment = { id: number | string; status: string; collector_id: number | string; transaction_amount: number; external_reference?: string; point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string } } };

async function platformToken(): Promise<string> {
  const clientId = process.env.CLUB_MP_CLIENT_ID;
  const clientSecret = process.env.CLUB_MP_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Mercado Pago da plataforma não configurado.");
  const response = await fetch(`${mpBase}/oauth/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }), signal: AbortSignal.timeout(15_000), cache: "no-store" });
  if (!response.ok) throw new Error(`Mercado Pago token indisponível (${response.status}).`);
  const body = await response.json() as { access_token?: string };
  if (!body.access_token) throw new Error("Mercado Pago não retornou token.");
  return body.access_token;
}

async function mpRequest<T>(path: string, token: string, method: "GET" | "POST", body?: unknown, idempotencyKey?: string): Promise<T> {
  const response = await fetch(`${mpBase}${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json", "X-Idempotency-Key": idempotencyKey || "" } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000), cache: "no-store" });
  if (!response.ok) throw new Error(`Mercado Pago indisponível (${response.status}).`);
  return response.json() as Promise<T>;
}

async function collectorId(token: string): Promise<string> {
  const account = await mpRequest<{ id?: number | string }>("/users/me", token, "GET");
  if (!account.id) throw new Error("Conta Mercado Pago não identificada.");
  return String(account.id);
}

export async function createAnalysisPix(db: Pool, input: { tenantId: string; userId: string; checkoutKey: string }) {
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(input.checkoutKey)) throw new Error("Chave de compra inválida.");
  const token = await platformToken();
  const collector = await collectorId(token);
  const client = await db.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [`analysis-purchase:${input.tenantId}`]);
    const tenant = await client.query<{ timezone: string; billing_cpf_cnpj: string | null; email: string }>(`SELECT t.timezone,t.billing_cpf_cnpj,u.email FROM tenants t JOIN tenant_members m ON m.tenant_id=t.id AND m.user_id=$2 AND m.role='owner' AND m.is_active=true JOIN account_users u ON u.id=m.user_id WHERE t.id=$1`, [input.tenantId, input.userId]);
    const row = tenant.rows[0];
    if (!row) throw new Error("Estabelecimento não encontrado.");
    const document = (row.billing_cpf_cnpj || "").replace(/\D/g, "");
    if (!/^\d{11}$|^\d{14}$/.test(document)) throw new Error("CPF ou CNPJ de cobrança ausente.");
    const month = monthKey(row.timezone || "America/Sao_Paulo");
    const found = await client.query<{ id: string; month_key: string; status: string; pix_code: string | null; pix_qr_base64: string | null }>(`SELECT id,month_key,status,pix_code,pix_qr_base64 FROM ai_analysis_purchases WHERE tenant_id=$1 AND checkout_key=$2`, [input.tenantId, input.checkoutKey]);
    let order = found.rows[0];
    if (order && order.month_key !== month) throw new Error("Compra pertence a outro mês.");
    if (!order) {
      const inserted = await client.query<typeof order>(`INSERT INTO ai_analysis_purchases(tenant_id,month_key,amount_cents,provider,checkout_key,status) VALUES($1,$2,$3,'mercadopago',$4,'pending') RETURNING id,month_key,status,pix_code,pix_qr_base64`, [input.tenantId, month, ANALYSIS_PRICE_CENTS, input.checkoutKey]);
      order = inserted.rows[0];
    }
    if (order.pix_code) return { id: order.id, status: order.status, qrCode: order.pix_code, qrCodeBase64: order.pix_qr_base64, amountCents: ANALYSIS_PRICE_CENTS };
    const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
    if (!appUrl?.startsWith("https://")) throw new Error("URL HTTPS da aplicação ausente.");
    const payment = await mpRequest<MpPayment>("/v1/payments", token, "POST", { transaction_amount: ANALYSIS_PRICE_CENTS / 100, description: "FolhaAgenda - análise avançada", payment_method_id: "pix", payer: { email: row.email, identification: { type: document.length === 11 ? "CPF" : "CNPJ", number: document } }, external_reference: order.id, notification_url: `${appUrl}/api/webhooks/analises/mercadopago` }, `analysis-pix-${order.id}`);
    if (!/^\d+$/.test(String(payment.id)) || String(payment.collector_id) !== collector || Math.round(payment.transaction_amount * 100) !== ANALYSIS_PRICE_CENTS || payment.external_reference !== order.id) throw new Error("Cobrança Mercado Pago divergente.");
    const pix = payment.point_of_interaction?.transaction_data;
    if (!pix?.qr_code) throw new Error("Mercado Pago não retornou código Pix.");
    await client.query(`UPDATE ai_analysis_purchases SET provider_payment_id=$3,pix_code=$4,pix_qr_base64=$5 WHERE id=$1 AND tenant_id=$2 AND provider='mercadopago' AND provider_payment_id IS NULL`, [order.id, input.tenantId, String(payment.id), pix.qr_code, pix.qr_code_base64 || null]);
    return { id: order.id, status: "pending", qrCode: pix.qr_code, qrCodeBase64: pix.qr_code_base64 || null, amountCents: ANALYSIS_PRICE_CENTS };
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [`analysis-purchase:${input.tenantId}`]).catch(() => {});
    client.release();
  }
}

export async function reconcileAnalysisPix(db: Pool, paymentId: string): Promise<void> {
  if (!/^[1-9][0-9]{0,24}$/.test(paymentId)) throw new Error("Pagamento inválido.");
  const token = await platformToken();
  const payment = await mpRequest<MpPayment>(`/v1/payments/${paymentId}`, token, "GET");
  if (String(payment.id) !== paymentId || !uuid.test(payment.external_reference || "") || String(payment.collector_id) !== await collectorId(token)) return;
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const found = await client.query<{ id: string; amount_cents: number }>(`SELECT id,amount_cents FROM ai_analysis_purchases WHERE id=$1 AND provider='mercadopago' AND provider_payment_id=$2 FOR UPDATE`, [payment.external_reference, paymentId]);
    const order = found.rows[0];
    if (order && Math.round(payment.transaction_amount * 100) === order.amount_cents) {
      if (payment.status === "approved") await client.query(`UPDATE ai_analysis_purchases SET status='paid',paid_at=COALESCE(paid_at,NOW()),next_attempt_at=NOW() WHERE id=$1 AND status='pending'`, [order.id]);
      if (payment.status === "pending" || payment.status === "in_process") await client.query(`UPDATE ai_analysis_purchases SET next_attempt_at=NOW()+INTERVAL '1 minute' WHERE id=$1 AND status='pending'`, [order.id]);
      if (["refunded", "charged_back"].includes(payment.status)) await client.query(`UPDATE ai_analysis_purchases SET status='refunded' WHERE id=$1 AND status IN ('pending','paid','reserved','consumed')`, [order.id]);
      if (["cancelled", "rejected"].includes(payment.status)) await client.query(`UPDATE ai_analysis_purchases SET status='failed' WHERE id=$1 AND status='pending'`, [order.id]);
    }
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; } finally { client.release(); }
}

export async function reconcilePendingAnalysisPix(db: Pool): Promise<void> {
  const pending = await db.query<{ provider_payment_id: string }>(`SELECT provider_payment_id FROM ai_analysis_purchases WHERE provider='mercadopago' AND status='pending' AND provider_payment_id IS NOT NULL AND next_attempt_at<=NOW() ORDER BY next_attempt_at,created_at LIMIT 20`);
  for (const item of pending.rows) {
    try { await reconcileAnalysisPix(db, item.provider_payment_id); }
    catch (error) { console.error("[ai-analysis-mp-reconcile]", error instanceof Error ? error.name : "unknown"); }
  }
}
