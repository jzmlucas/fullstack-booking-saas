import type { Pool } from "pg";
import { decryptMerchantSecret, saveMerchantAsaasAccount } from "@/lib/club-merchant-asaas";

export type MerchantEnvironment = "sandbox" | "production";
const HOSTS: Record<MerchantEnvironment, string> = {
  sandbox: "https://api-sandbox.asaas.com/v3",
  production: "https://api.asaas.com/v3",
};

export async function verifyAsaasKey(apiKey: string, environment: MerchantEnvironment) {
  const response = await fetch(`${HOSTS[environment]}/myAccount`, {
    headers: { access_token: apiKey, Accept: "application/json", "User-Agent": "FolhaAgenda/1.0" },
    signal: AbortSignal.timeout(15000), cache: "no-store",
  });
  if (!response.ok) throw new Error("Não foi possível validar a chave Asaas na conta selecionada");
  const body = await response.json() as { id?: string; name?: string };
  if (!body.id) throw new Error("A API Asaas não retornou a identificação da conta");
  return { accountId: body.id, accountName: typeof body.name === "string" ? body.name : null };
}

export async function connectMerchantAsaas(db: Pool, input: {
  tenantId: string; apiKey: string; webhookToken: string; environment: MerchantEnvironment;
}) {
  // Validate with the provider before storing or enabling credentials.
  const identity = await verifyAsaasKey(input.apiKey, input.environment);
  await saveMerchantAsaasAccount(db, input);
  const updated = await db.query(`UPDATE club_merchant_payment_accounts
    SET verified_at=now(), enabled=true, updated_at=now()
    WHERE tenant_id=$1 RETURNING tenant_id`, [input.tenantId]);
  if (updated.rowCount !== 1) throw new Error("Não foi possível habilitar a conta Asaas");
  return identity;
}

export async function merchantConnectionStatus(db: Pool, tenantId: string) {
  const result = await db.query(`SELECT environment, enabled, verified_at, updated_at
    FROM club_merchant_payment_accounts WHERE tenant_id=$1`, [tenantId]);
  if (!result.rowCount) return { connected: false };
  const account = result.rows[0];
  return { connected: Boolean(account.enabled && account.verified_at), environment: account.environment,
    verifiedAt: account.verified_at, updatedAt: account.updated_at };
}

export async function disconnectMerchantAsaas(db: Pool, tenantId: string) {
  // Disable instead of deleting credentials: preserve auditability and prevent new requests.
  await db.query(`UPDATE club_merchant_payment_accounts SET enabled=false, updated_at=now()
    WHERE tenant_id=$1`, [tenantId]);
}
