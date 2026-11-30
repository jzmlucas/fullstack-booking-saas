import { NextRequest, NextResponse } from "next/server";
import { applySessionCookie, createAuthSession } from "@/lib/auth";
import { clientIp, createEphemeralDemo, DEMO_LIMITS } from "@/lib/demo-tenant";
import { securityHeaders, clientIpFrom } from "@/lib/security";
import { enforceRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  const ip = clientIp(request.headers);
  const rate = await enforceRateLimit(request, RATE_LIMITS.demo, [
    { type: "ip", value: clientIpFrom(request) },
  ]);
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));

  const result = await createEphemeralDemo(ip);

  if (!result.ok) {
    const status = result.code === "RATE_LIMIT" || result.code === "CAPACITY" ? 429 : 500;
    return NextResponse.json(
      {
        error: result.error,
        code: result.code,
        limits: {
          ttlMinutes: DEMO_LIMITS.TTL_MS / 60000,
          maxPerIpPerHour: DEMO_LIMITS.MAX_PER_IP_PER_HOUR,
          maxActivePerIp: DEMO_LIMITS.MAX_ACTIVE_PER_IP,
          maxActiveGlobal: DEMO_LIMITS.MAX_ACTIVE_GLOBAL,
        },
      },
      { status }
    );
  }

  const sessionUser = {
    id: result.memberId,
    tenantId: result.tenantId,
    name: result.name,
    email: result.email,
    role: "owner" as const,
    tenantSlug: result.slug,
    tenantName: `Demo Barbearia`,
  };

  const response = NextResponse.json({
    success: true,
    demo: true,
    ephemeral: true,
    user: sessionUser,
    slug: result.slug,
    expiresAt: result.expiresAt,
    publicUrl: `/${result.slug}`,
    redirectUrl: "/painel",
    message: "Demo criada. Expira em 1 hora e é só sua.",
  });
  const token = await createAuthSession(sessionUser, request, { demo: true });
  await applySessionCookie(response, token, { demo: true });
  return securityHeaders(response);
}
