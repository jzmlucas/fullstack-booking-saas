import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { connectMerchantAsaas, disconnectMerchantAsaas, merchantConnectionStatus } from "@/lib/club-asaas-connection";
import { getClubPaymentReadiness } from "@/lib/club-payment-readiness";

const schema = z.object({
  environment: z.enum(["sandbox", "production"]),
  apiKey: z.string().min(16).max(1024),
  webhookToken: z.string().min(32).max(1024),
}).strict();
const respond = (data: unknown, status = 200) => securityHeaders(NextResponse.json(data, { status }));
async function authorize(req: NextRequest, sensitive: boolean) {
  const auth = await requireAuth(req, ["owner"]);
  if ("errorResponse" in auth) return { error: auth.errorResponse };
  const rate = await enforceRateLimit(req, sensitive ? RATE_LIMITS.panelSensitive : RATE_LIMITS.panelRead,
    rateLimitDimensions(req, { type: "user", value: auth.user.id }, { type: "tenant", value: auth.user.tenantId }));
  if (!rate.allowed) return { error: rateLimitResponse(rate) };
  return { tenantId: auth.user.tenantId };
}
export async function GET(req: NextRequest) {
  const auth = await authorize(req, false);
  if ("error" in auth) return auth.error;
  if (!pool) return respond({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, 503);
  try {
    const [asaas, payments] = await Promise.all([
      merchantConnectionStatus(pool, auth.tenantId!),
      getClubPaymentReadiness(pool, auth.tenantId!),
    ]);
    return respond({ ...asaas, paymentsEnabled: payments.enabled, preferredProvider: payments.provider });
  }
  catch { return respond({ error: "Falha ao consultar integração" }, 500); }
}
export async function POST(req: NextRequest) {
  const auth = await authorize(req, true);
  if ("error" in auth) return auth.error;
  if (!pool) return respond({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, 503);
  let body: unknown;
  try { body = await req.json(); } catch { return respond({ error: "Não foi possível ler os dados enviados. Atualize a página e tente novamente." }, 400); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return respond({ error: "Configuração inválida" }, 400);
  try {
    const result = await connectMerchantAsaas(pool, { tenantId: auth.tenantId!, ...parsed.data });
    return respond({ connected: true, environment: parsed.data.environment, accountId: result.accountId });
  } catch (err) {
    // Never expose provider response bodies, tokens, or secrets to clients.
    console.error("[club merchant connect]", err instanceof Error ? err.name : "unknown");
    return respond({ error: "Não foi possível validar ou salvar a conta Asaas" }, 422);
  }
}
export async function DELETE(req: NextRequest) {
  const auth = await authorize(req, true);
  if ("error" in auth) return auth.error;
  if (!pool) return respond({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, 503);
  try { await disconnectMerchantAsaas(pool, auth.tenantId!); return respond({ connected: false }); }
  catch { return respond({ error: "Falha ao desabilitar integração" }, 500); }
}
