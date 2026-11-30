import { NextRequest, NextResponse } from "next/server";
import { findTenantBySlug } from "@/lib/server-data";
import { calculateAvailableSlots } from "@/lib/slot-engine";
import { securityHeaders } from "@/lib/security";
import { slugSchema, isoDateSchema, uuidSchema } from "@/lib/api-validation";
import { enforceRateLimit, publicRateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { publicBookingAccess, getPublicTenantSettings } from "@/lib/public-access";

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawSlug } = await params;
  const slugResult = slugSchema.safeParse(rawSlug);
  if (!slugResult.success) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const slug = slugResult.data;
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado" }, { status: 404 }));
  const billingAccess = publicBookingAccess(tenant);
  if (!billingAccess.allowed) {
    return securityHeaders(NextResponse.json({ error: billingAccess.reason, code: "SUBSCRIPTION_INACTIVE" }, { status: 402 }));
  }
  const tenantSettings = await getPublicTenantSettings(tenant);
  if (!tenantSettings.online_booking_enabled) {
    return securityHeaders(NextResponse.json({ error: "O agendamento online está desativado por este estabelecimento.", code: "ONLINE_BOOKING_DISABLED" }, { status: 403 }));
  }
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicRead,
    publicRateLimitDimensions(request, tenant.id));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));

  const { searchParams } = new URL(request.url);
  const serviceIdResult = uuidSchema.safeParse(searchParams.get("serviceId"));
  const dateResult = isoDateSchema.safeParse(searchParams.get("date"));
  const professionalRaw = searchParams.get("professionalId") || "any";
  const professionalIdResult = professionalRaw === "any" ? { success: true as const, data: "any" } : uuidSchema.safeParse(professionalRaw);
  if (!serviceIdResult.success || !dateResult.success || !professionalIdResult.success) {
    return securityHeaders(NextResponse.json({ error: "Parâmetros de agenda inválidos." }, { status: 400 }));
  }

  const slots = await calculateAvailableSlots({
    tenantId: tenant.id,
    serviceId: serviceIdResult.data,
    professionalId: professionalIdResult.data,
    dateString: dateResult.data,
  });

  return securityHeaders(NextResponse.json({
    tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, slotStepMinutes: tenant.slot_step_minutes },
    date: dateResult.data,
    slots,
  }));
}
