import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { createAnalysisPix } from "@/lib/ai-analysis-mp";
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { sameOriginRequest, securityHeaders } from "@/lib/security";
import { buildSnapshot } from "@/lib/ai-analysis";

export async function purchaseAnalysis(request: NextRequest) {
  const respond = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status }));
  if (!sameOriginRequest(request).allowed) return respond({ error: "Origem inválida." }, 403);
  const auth = await requireAuth(request, ["owner"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  if (auth.user.isDemo) return respond({ error: "Compra indisponível na demonstração." }, 403);
  const rate = await enforceRateLimit(request, RATE_LIMITS.billing, rateLimitDimensions(request,
    { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return respond({ error: "Banco indisponível." }, 503);
  const checkoutKey = request.headers.get("Idempotency-Key") || "";
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(checkoutKey)) return respond({ error: "Chave de compra inválida." }, 400);
  try {
    const snapshot = await buildSnapshot(pool, auth.user.tenantId);
    if (!snapshot.totals.bookings) return respond({ error: "Ainda não há agendamentos para analisar." }, 422);
    const order = await createAnalysisPix(pool, { tenantId: auth.user.tenantId, userId: auth.user.userId || auth.user.id, checkoutKey });
    return respond(order, 201);
  } catch (error) {
    console.error("[ai-analysis] purchase failed", error instanceof Error ? error.name : "unknown");
    return respond({ error: "Não foi possível criar a cobrança. Verifique os dados de cobrança e tente novamente." }, 502);
  }
}
