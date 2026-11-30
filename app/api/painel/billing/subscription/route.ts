import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { pool } from "@/lib/db";
import { asaasFetch, AsaasNotConfiguredError } from "@/lib/asaas";
import { publicApiErrorMessage } from "@/lib/utils";

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner"], { allowBilling: true });
  if ("errorResponse" in auth) return auth.errorResponse;

  const rate = await enforceRateLimit(
    request,
    RATE_LIMITS.billing,
    rateLimitDimensions(request,
      { type: "user", value: auth.user.id },
      { type: "tenant", value: auth.user.tenantId }
    )
  );
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return NextResponse.json({ error: "Não foi possível acessar a cobrança agora. Tente novamente em instantes." }, { status: 503 });

  const tenantId = auth.user.tenantId;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
      [`billing:${tenantId}`]
    );

    const { rows } = await client.query(
      `SELECT id, subscription_status, asaas_subscription_id, current_period_end,
              trial_ends_at, subscription_cancel_at_period_end
         FROM tenants
        WHERE id = $1
        FOR UPDATE`,
      [tenantId]
    );
    const tenant = rows[0];
    if (!tenant) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 });
    }

    if (tenant.subscription_cancel_at_period_end) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "O cancelamento da assinatura já foi solicitado." }, { status: 409 });
    }

    if (!tenant.asaas_subscription_id) {
      await client.query(
        `UPDATE tenants
            SET subscription_status = CASE WHEN subscription_status = 'trialing' THEN 'canceled' ELSE subscription_status END,
                subscription_canceled_at = CASE WHEN subscription_status = 'trialing' THEN NOW() ELSE subscription_canceled_at END,
                subscription_cancel_at_period_end = false,
                subscription_cancel_requested_at = NOW(),
                updated_at = NOW()
          WHERE id = $1`,
        [tenantId]
      );
      await client.query("COMMIT");
      return NextResponse.json({
        success: true,
        canceledImmediately: tenant.subscription_status === "trialing",
        message: tenant.subscription_status === "trialing"
          ? "O teste e a assinatura foram cancelados."
          : "Não há uma assinatura ativa no Asaas para cancelar.",
      });
    }

    // Encerra a recorrência no Asaas para impedir a próxima cobrança.
    // O acesso local permanece até current_period_end, que é o período já pago.
    await asaasFetch(
      "DELETE",
      `/subscriptions/${encodeURIComponent(tenant.asaas_subscription_id)}`
    );

    const periodEnd = tenant.current_period_end ? new Date(tenant.current_period_end) : null;
    const keepAccessUntilPeriodEnd =
      tenant.subscription_status === "active" &&
      periodEnd &&
      periodEnd.getTime() > Date.now();

    await client.query(
      `UPDATE tenants
          SET subscription_cancel_at_period_end = $2,
              subscription_cancel_requested_at = NOW(),
              subscription_status = CASE WHEN $2 THEN subscription_status ELSE 'canceled' END,
              updated_at = NOW()
        WHERE id = $1`,
      [tenantId, Boolean(keepAccessUntilPeriodEnd)]
    );
    await client.query("COMMIT");

    return NextResponse.json({
      success: true,
      canceledImmediately: !keepAccessUntilPeriodEnd,
      effectiveAt: keepAccessUntilPeriodEnd ? periodEnd!.toISOString() : null,
      message: keepAccessUntilPeriodEnd
        ? `Assinatura cancelada no Asaas. Você continuará com acesso até ${periodEnd!.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}; não haverá nova cobrança.`
        : "Assinatura cancelada.",
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err instanceof AsaasNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[billing subscription cancel]", err);
    return NextResponse.json(
      { error: publicApiErrorMessage(err, "Não foi possível cancelar a assinatura.") },
      { status: 502 }
    );
  } finally {
    client.release();
  }
}
