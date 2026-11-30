import { NextRequest, NextResponse } from "next/server";
import { cleanupExpiredDemos } from "@/lib/demo-tenant";
import { securityHeaders, clientIpFrom } from "@/lib/security";
import { enforceRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

function authorized(request: NextRequest) {
  const secret = process.env.INTERNAL_CRON_SECRET;
  if (!secret) return false;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  return supplied.length > 0 && supplied === secret;
}

export async function POST(request: NextRequest) {
  if (!authorized(request)) return securityHeaders(NextResponse.json({ error: "Não autorizado." }, { status: 401 }));
  const rate = await enforceRateLimit(request, { name: "internal-cleanup", limit: 10, windowSeconds: 15 * 60 }, [
    { type: "ip", value: clientIpFrom(request) },
  ]);
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));
  try {
    const deleted = await cleanupExpiredDemos();
    return securityHeaders(NextResponse.json({ ok: true, deleted }));
  } catch {
    return securityHeaders(NextResponse.json({ ok: false, error: "Falha na limpeza." }, { status: 500 }));
  }
}

export async function GET(request: NextRequest) {
  return POST(request);
}
