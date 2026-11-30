import type { Pool } from "pg";

export async function getClubPaymentReadiness(db: Pool, tenantId: string) {
  const { rows } = await db.query(`
    SELECT COALESCE(pref.preferred_provider, 'asaas') AS provider,
      COALESCE(asaas.enabled AND asaas.verified_at IS NOT NULL, false) AS asaas_ready,
      COALESCE(mp.enabled, false) AS mercadopago_ready
    FROM (SELECT $1::uuid AS tenant_id) tenant
    LEFT JOIN club_merchant_payment_preferences pref ON pref.tenant_id=tenant.tenant_id
    LEFT JOIN club_merchant_payment_accounts asaas ON asaas.tenant_id=tenant.tenant_id
    LEFT JOIN club_merchant_mercadopago_accounts mp ON mp.tenant_id=tenant.tenant_id
  `, [tenantId]);
  const row = rows[0];
  const enabled = row?.provider === "mercadopago"
    ? row.mercadopago_ready === true && process.env.CLUB_MP_CHECKOUT_ENABLED === "true"
    : row?.asaas_ready === true;
  return { enabled, provider: row?.provider || "asaas" };
}
