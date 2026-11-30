import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";

/** Revokes local use of seller credentials. Does not cancel remote subscriptions. */
export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (!pool) return NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 });
  const tenantId = auth.user.tenantId;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const active = await client.query(`SELECT 1 FROM club_subscriptions
      WHERE tenant_id=$1 AND payment_provider='mercadopago'
        AND (status IN ('active','pending') OR checkout_state IN ('provider_pending','ready')) LIMIT 1`, [tenantId]);
    if (active.rowCount) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Existem assinaturas vinculadas ao Mercado Pago. Cancele ou migre essas assinaturas com segurança antes de desconectar." }, { status: 409 });
    }
    await client.query(`UPDATE club_merchant_mercadopago_accounts
      SET enabled=false, encrypted_access_token='', encrypted_refresh_token='', updated_at=now()
      WHERE tenant_id=$1`, [tenantId]);
    await client.query(`UPDATE club_merchant_payment_preferences SET preferred_provider='asaas',updated_at=now()
      WHERE tenant_id=$1 AND preferred_provider='mercadopago'`, [tenantId]);
    await client.query("COMMIT");
    return NextResponse.json({ disconnected: true, note: "Desconexão local concluída. Revogue também a autorização na sua conta Mercado Pago." });
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return NextResponse.json({ error: "Não foi possível desconectar a conta" }, { status: 503 });
  } finally { client.release(); }
}
