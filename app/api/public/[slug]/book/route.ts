import { clubPortalIdentity } from "@/lib/club-portal";
import { NextRequest, NextResponse } from "next/server";
import { findTenantBySlug } from "@/lib/server-data";
import { BookingEngine } from "@/lib/core/booking-engine";
import { parseJson } from "@/lib/api-validation";
import { BookSchema } from "@/lib/schemas";
import { securityHeaders, noStoreResponse, bookingActorFromRequest } from "@/lib/security";
import { enforceRateLimit, publicRateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { abuseSubject, checkHoldProtection } from "@/lib/hold-protection";
import { publicApiErrorMessage } from "@/lib/utils";
import { publicBookingAccess, getPublicTenantSettings } from "@/lib/public-access";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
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
  const actor = bookingActorFromRequest(request);
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicBook,
    publicRateLimitDimensions(request, tenant.id, { type: "actor", value: actor.actorId }));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));

  try {
    const parsed = await parseJson(request, BookSchema);
    if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
    const { holdId, customerName, customerPhone, customerEmail, consentMessages, reminderEnabled, reminderOffsetMinutes, idempotencyKey, clubBenefit } = parsed.data;

    // A club benefit requires a real portal session. Never trust client-supplied customer IDs.
    let clubEntitlement: {subscriptionId:string;benefitId:string;verifiedCustomerId:string}|undefined;
    if (clubBenefit) {
      const origin = request.headers.get("origin");
      const host = request.headers.get("host");
      if (!origin || !host || new URL(origin).host !== host) {
        return securityHeaders(NextResponse.json({error:"Origem não autorizada"},{status:403}));
      }
      const identity = await clubPortalIdentity(request,tenant.id);
      if (!identity || identity.tenantId !== tenant.id) {
        return securityHeaders(NextResponse.json({error:"Entre no portal do clube para utilizar créditos"},{status:401}));
      }
      clubEntitlement = {subscriptionId:clubBenefit.subscriptionId,benefitId:clubBenefit.benefitId,verifiedCustomerId:identity.customerId};
    }

    // O hold já limita o IP; na confirmação, o limite público continua cobrindo
    // IP + tenant e a proteção de hold acompanha apenas o ator desta reserva.
    const protection = await checkHoldProtection(tenant.id, [abuseSubject("actor", actor.actorId)], false);
    if (!protection.allowed) return securityHeaders(NextResponse.json({ error: "Muitas tentativas. Aguarde alguns minutos.", code: protection.reason }, { status: 429, headers: protection.reason === "RATE_LIMITED" ? { "Retry-After": String(protection.retryAfterSec) } : undefined }));

    const result = await BookingEngine.confirmBooking({
      tenantId: tenant.id,
      holdId,
      customerName,
      customerPhone,
      customerEmail,
      consentMessages,
      reminderEnabled,
      reminderOffsetMinutes,
      idempotencyKey,
      clubEntitlement,
    });

    if (!result.success || !result.data) {
      const status =
        result.errorCode === "TENANT_UNAVAILABLE"
          ? 403
          : result.errorCode === "VERSION_MISMATCH" || result.errorCode === "HOLD_EXPIRED"
            ? 409
            : 400;
      return NextResponse.json({ error: result.errorMessage, code: result.errorCode }, { status });
    }

    return noStoreResponse(NextResponse.json({
      success: true,
      appointment: result.data,
      cancelToken: result.data.cancel_token,
      isIdempotentReplay: result.errorCode === "IDEMPOTENT_REPLAY",
    }));
  } catch (err: any) {
    return NextResponse.json({ error: publicApiErrorMessage(err, "Erro ao confirmar agendamento") }, { status: 500 });
  }
}
