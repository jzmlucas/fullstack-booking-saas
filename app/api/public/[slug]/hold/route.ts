import { publicApiErrorMessage } from "@/lib/utils";
import { NextRequest, NextResponse } from "next/server";
import { parseJson } from "@/lib/api-validation";
import { HoldSchema, ReleaseHoldSchema } from "@/lib/schemas";
import { securityHeaders, noStoreResponse } from "@/lib/security";
import { findTenantBySlug } from "@/lib/server-data";
import { BookingEngine } from "@/lib/core/booking-engine";
import {
  abuseSubject,
  checkHoldProtection,
  turnstileSiteKey,
  verifyTurnstile,
} from "@/lib/hold-protection";
import {
  bookingActorFromRequest,
  clientIpFrom,
  setBookingActorCookie,
} from "@/lib/security";
import { enforceRateLimit, publicRateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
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
  try {
    const parsed = await parseJson(request, HoldSchema);
    if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
    const { professionalId, serviceId, startAt, serviceVersion, turnstileToken } = parsed.data;

    const actor = bookingActorFromRequest(request);
    const ip = clientIpFrom(request);
    const hasTrustedIp = ip !== "untrusted-proxy" && ip !== "unknown";
    if (process.env.NODE_ENV === "production" && !process.env.TURNSTILE_SECRET_KEY) {
      return securityHeaders(NextResponse.json(
        { error: "A proteção antiabuso do agendamento não está configurada." },
        { status: 503 }
      ));
    }
    const subjects = [
      abuseSubject("actor", actor.actorId),
      ...(hasTrustedIp ? [abuseSubject("ip", ip)] : []),
    ];

    // Sem IP confiável, um cliente pode trocar o cookie de ator a cada tentativa.
    // O desafio protege o primeiro hold sem consumir a cota de outros clientes.
    let captchaVerified = false;
    if (process.env.NODE_ENV === "production" && !hasTrustedIp) {
      const verification = await verifyTurnstile(
        typeof turnstileToken === "string" ? turnstileToken : "",
        ip,
        "booking_hold"
      );
      if (verification.enabled && !verification.valid) {
        return NextResponse.json(
          {
            error: "Confirme que você é uma pessoa para continuar.",
            code: "CAPTCHA_REQUIRED",
            turnstileSiteKey: turnstileSiteKey(),
          },
          { status: 429 }
        );
      }
      captchaVerified = true;
    }

    let protection = await checkHoldProtection(tenant.id, subjects, captchaVerified);
    if (!protection.allowed && protection.reason === "CAPTCHA_REQUIRED") {
      const verification = await verifyTurnstile(
        typeof turnstileToken === "string" ? turnstileToken : "",
        ip,
        "booking_hold"
      );
      if (verification.enabled && !verification.valid) {
        return NextResponse.json(
          {
            error: "Confirme que você é uma pessoa para continuar.",
            code: "CAPTCHA_REQUIRED",
            turnstileSiteKey: turnstileSiteKey(),
          },
          { status: 429 }
        );
      }
      protection = await checkHoldProtection(tenant.id, subjects, true);
    }
    if (!protection.allowed) {
      return NextResponse.json(
        {
          error: protection.reason === "RATE_LIMITED"
            ? "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente."
            : "Confirme que você é uma pessoa para continuar.",
          code: protection.reason,
          turnstileSiteKey: protection.reason === "CAPTCHA_REQUIRED" ? turnstileSiteKey() : undefined,
        },
        {
          status: 429,
          headers: protection.reason === "RATE_LIMITED"
            ? { "Retry-After": String(protection.retryAfterSec) }
            : undefined,
        }
      );
    }

    const result = await BookingEngine.createHold({
      tenantId: tenant.id,
      professionalId,
      serviceId,
      startAt,
      serviceVersion,
      holdActorId: actor.actorId,
    });

    if (!result.success || !result.data) {
      const status =
        result.errorCode === "SLOT_TAKEN" || result.errorCode === "TIME_OFF"
          ? 409
          : result.errorCode === "HOLD_CAPACITY_REACHED"
            ? 429
          : result.errorCode === "HOLD_LIMIT_REACHED"
            ? 429
          : result.errorCode === "INVALID_DATA" ||
              result.errorCode === "OUTSIDE_SCHEDULE" ||
              result.errorCode === "VERSION_MISMATCH"
            ? 400
            : result.errorCode === "TENANT_UNAVAILABLE"
              ? 403
              : 500;
      return NextResponse.json(
        { error: result.errorMessage, code: result.errorCode },
        { status }
      );
    }

    const response = noStoreResponse(NextResponse.json({
      success: true,
      holdId: result.data.id,
      holdExpiresAt: result.data.hold_expires_at,
      appointment: result.data,
    }));
    if (actor.token) setBookingActorCookie(response, actor.token);
    return response;
  } catch (err: any) {
    return NextResponse.json({ error: publicApiErrorMessage(err, "Erro ao processar reserva") }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return NextResponse.json({ error: "Estabelecimento não encontrado" }, { status: 404 });
  const actor = bookingActorFromRequest(request);
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicManage,
    publicRateLimitDimensions(request, tenant.id, { type: "actor", value: actor.actorId }));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));

  try {
    const parsed = await parseJson(request, ReleaseHoldSchema);
    if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
    const { holdId } = parsed.data;
    const actor = bookingActorFromRequest(request);
    const result = await BookingEngine.releaseHold(tenant.id, holdId, actor.actorId);
    if (!result.success) {
      return NextResponse.json({ error: result.errorMessage, code: result.errorCode }, { status: 409 });
    }
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: publicApiErrorMessage(err, "Não foi possível liberar a reserva.") }, { status: 500 });
  }
}
