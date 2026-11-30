import { isoDateSchema, slugSchema, uuidSchema } from "@/lib/api-validation";
import { enforceRateLimit, publicRateLimitDimensions, RATE_LIMITS, rateLimitResponse } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";
import { findTenantBySlug } from "@/lib/server-data";
import { publicBookingAccess, getPublicTenantSettings } from "@/lib/public-access";
import { calculateAvailableSlots } from "@/lib/slot-engine";
import { NextRequest, NextResponse } from "next/server";

function addDays(dateString: string, days: number): string {
  const [y, m, d] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawSlug } = await params;
  const slugResult = slugSchema.safeParse(rawSlug);
  if (!slugResult.success) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const tenant = await findTenantBySlug(slugResult.data);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 }));
  const billingAccess = publicBookingAccess(tenant!);
  if (!billingAccess.allowed) return securityHeaders(NextResponse.json({ error: billingAccess.reason, code: "SUBSCRIPTION_INACTIVE" }, { status: 402 }));
  const tenantSettings = await getPublicTenantSettings(tenant);
  if (!tenantSettings.online_booking_enabled) return securityHeaders(NextResponse.json({ error: "O agendamento online está desativado por este estabelecimento.", code: "ONLINE_BOOKING_DISABLED" }, { status: 403 }));
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicExpensiveRead,
    publicRateLimitDimensions(request, tenant.id));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));

  const { searchParams } = new URL(request.url);
  const fromResult = isoDateSchema.safeParse(searchParams.get("from"));
  const serviceResult = uuidSchema.safeParse(searchParams.get("serviceId"));
  const professionalRaw = searchParams.get("professionalId") || "any";
  const professionalResult = professionalRaw === "any"
    ? { success: true as const, data: "any" as const }
    : uuidSchema.safeParse(professionalRaw);
  if (!fromResult.success || !serviceResult.success || !professionalResult.success) {
    return securityHeaders(NextResponse.json({ error: "Parâmetros de disponibilidade inválidos." }, { status: 400 }));
  }

  const searchRate = await enforceRateLimit(request, RATE_LIMITS.publicSearch,
    publicRateLimitDimensions(request, tenant.id));
  if (!searchRate.allowed) return securityHeaders(rateLimitResponse(searchRate));

  const configuredMax = Number(process.env.PUBLIC_NEXT_AVAILABLE_MAX_DAYS || 60);
  const maxDays = Math.min(
    Number.isInteger(configuredMax) && configuredMax >= 1 ? configuredMax : 60,
    Number(tenant.max_lead_days || 60),
    90
  );
  for (let offset = 0; offset <= maxDays; offset++) {
    const date = addDays(fromResult.data, offset);
    const slots = await calculateAvailableSlots({
      tenantId: tenant.id,
      serviceId: serviceResult.data,
      professionalId: professionalResult.data,
      dateString: date,
    });
    if (slots.length > 0) return securityHeaders(NextResponse.json({ date, slots }));
  }
  return securityHeaders(NextResponse.json({ date: null, slots: [] }));
}
