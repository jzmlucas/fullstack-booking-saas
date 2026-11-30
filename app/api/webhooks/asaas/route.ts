import { enforceRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { processAsaasWebhook, type AsaasWebhookPayload } from "@/lib/asaas";
import { processAnalysisPaymentEvent } from "@/lib/ai-analysis-billing";
import { pool } from "@/lib/db";

export const runtime = "nodejs";

function tokenMatches(actual: string, expected: string): boolean {
  if (!actual || !expected) return false;
  const left = createHash("sha256").update(actual).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

/** Recebe APENAS eventos da conta Asaas central do FolhaAgenda. */
export async function POST(request: NextRequest) {
  const rate = await enforceRateLimit(request, RATE_LIMITS.webhook);
  if (!rate.allowed) return rateLimitResponse(rate);
  const configuredToken = process.env.ASAAS_WEBHOOK_TOKEN?.trim();
  if (!configuredToken || configuredToken.startsWith("mock_")) {
    console.error("SaaS Asaas webhook token is not configured");
    return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  }
  const token = request.headers.get("asaas-access-token") || "";
  if (token.length > 512 || !tokenMatches(token, configuredToken)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const contentLength = request.headers.get("content-length");
  if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > 256 * 1024)) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > 256 * 1024) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }
  let payload: AsaasWebhookPayload;
  try {
    payload = JSON.parse(raw) as AsaasWebhookPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || typeof payload.id !== "string" ||
      payload.id.length < 1 || payload.id.length > 255 || typeof payload.event !== "string") {
    return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  }
  try {
    // Cobranças avulsas de IA são da plataforma, não assinaturas SaaS nem clubes.
    if (pool && await processAnalysisPaymentEvent(pool, payload)) {
      return NextResponse.json({ success: true });
    }
    const result = await processAsaasWebhook(payload.id, payload);
    return NextResponse.json(result);
  } catch (error) {
    console.error("SaaS webhook processing failed", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Processing failed" }, { status: 503 });
  }
}
