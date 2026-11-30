import { createHash, randomBytes, timingSafeEqual, createHmac } from "crypto";
import { isIP } from "node:net";
import { NextRequest, NextResponse } from "next/server";

export const SESSION_COOKIE = "hdm_session";
export const BOOKING_ACTOR_COOKIE = "hdm_booking_actor";

const SESSION_TTL_SECONDS = 8 * 60 * 60;
const REMEMBER_TTL_SECONDS = 30 * 24 * 60 * 60;
const DEMO_TTL_SECONDS = 60 * 60;

function requiredSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("SESSION_SECRET deve ter pelo menos 32 bytes e não pode usar fallback.");
  }
  return secret;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function createOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function signPayload(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", requiredSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySignedPayload<T extends object>(token: string): T | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [body, sig] = parts;
    const expected = createHmac("sha256", requiredSecret()).update(body).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp?: number };
    if (typeof parsed.exp === "number" && parsed.exp <= Date.now()) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

export function sessionCookieOptions(maxAgeSeconds: number) {
  const isProd = process.env.NODE_ENV === "production";
  return {
    path: "/",
    httpOnly: true as const,
    secure: isProd,
    sameSite: "strict" as const,
    maxAge: maxAgeSeconds,
  };
}

export function setSessionCookie(response: NextResponse, token: string, maxAgeSeconds: number) {
  // __Host- cookies são usados em produção: sem Domain, Path=/ e Secure.
  // Em desenvolvimento HTTP local usamos o mesmo nome sem o prefixo para não quebrar o ambiente.
  const name = process.env.NODE_ENV === "production" ? "__Host-hdm_session" : SESSION_COOKIE;
  response.cookies.set(name, token, sessionCookieOptions(maxAgeSeconds));
}

export function clearSessionCookie(response: NextResponse) {
  const options = { ...sessionCookieOptions(0), maxAge: 0 };
  response.cookies.set(SESSION_COOKIE, "", options);
  response.cookies.set("__Host-hdm_session", "", { ...options, secure: true });
}

export function readSessionToken(request: NextRequest): string | null {
  return (
    request.cookies.get(process.env.NODE_ENV === "production" ? "__Host-hdm_session" : SESSION_COOKIE)?.value ||
    null
  );
}

export function bookingActorFromRequest(request: NextRequest): { actorId: string; token?: string } {
  const token = request.cookies.get(BOOKING_ACTOR_COOKIE)?.value;
  const parsed = token
    ? verifySignedPayload<{ kind?: string; actorId?: string }>(token)
    : null;
  if (parsed?.kind === "booking-actor" && typeof parsed.actorId === "string" && /^[a-f0-9]{48}$/i.test(parsed.actorId)) {
    return { actorId: parsed.actorId };
  }

  const actorId = randomBytes(24).toString("hex");
  return {
    actorId,
    token: signPayload({ kind: "booking-actor", actorId, exp: Date.now() + 365 * 24 * 60 * 60 * 1000 }),
  };
}

export function setBookingActorCookie(response: NextResponse, token: string) {
  response.cookies.set(BOOKING_ACTOR_COOKIE, token, {
    ...sessionCookieOptions(365 * 24 * 60 * 60),
    // O cookie de ator não carrega autenticação de painel; ainda assim é HttpOnly.
  });
}

export function clientIpFromHeaders(headers: Headers): string {
  // Headers de proxy só são confiáveis quando a infraestrutura foi configurada
  // explicitamente para sobrescrevê-los. Caso contrário, um cliente consegue
  // fabricar X-Forwarded-For e escapar dos limites por IP.
  const trustProxy = process.env.TRUST_PROXY_HEADERS === "true";
  if (!trustProxy) return "untrusted-proxy";
  const xf = headers.get("x-forwarded-for");
  const candidate = xf?.split(",")[0].trim() || headers.get("x-real-ip")?.trim() || "";
  return isIP(candidate) ? candidate : "unknown";
}

export function clientIpFrom(request: NextRequest): string {
  return clientIpFromHeaders(request.headers);
}

export function noStoreResponse(response: NextResponse): NextResponse {
  // Agendamento é transacional. Nunca permitir cache em CDN/proxy, inclusive
  // quando a camada externa estiver configurada com regras agressivas de cache.
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("CDN-Cache-Control", "no-store");
  response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  return response;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}


type OriginCheckResult = {
  allowed: boolean;
  expectedOrigin: string;
  receivedOrigin: string | null;
};

function normalizeOrigin(value: string | null | undefined): string | null {
  if (!value) return null;

  try {
    const url = new URL(value.trim());

    // Origins nunca carregam path/query/fragment. Remover a barra final
    // também evita divergências triviais entre configurações.
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (url.username || url.password) return null;

    return url.origin;
  } catch {
    return null;
  }
}

function configuredOrigins(): string[] {
  const values = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.NEXT_PUBLIC_SITE_URL,
    ...(process.env.CSRF_ALLOWED_ORIGINS || "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  ];

  return [...new Set(values.map(normalizeOrigin).filter((value): value is string => Boolean(value)))];
}

function isEquivalentPublicHost(candidate: URL, configured: URL): boolean {
  const candidateHost = candidate.hostname.toLowerCase();
  const configuredHost = configured.hostname.toLowerCase();

  if (candidateHost === configuredHost) {
    return candidate.port === configured.port;
  }

  // O FolhaAgenda pode ser publicado tanto em exemplo.com quanto
  // www.exemplo.com. Aceitamos somente essa equivalência explícita;
  // nenhum subdomínio arbitrário é aceito.
  const candidateWithoutWww = candidateHost.startsWith("www.")
    ? candidateHost.slice(4)
    : candidateHost;
  const configuredWithoutWww = configuredHost.startsWith("www.")
    ? configuredHost.slice(4)
    : configuredHost;

  return (
    candidate.port === configured.port &&
    candidateWithoutWww === configuredWithoutWww &&
    (candidateHost === configuredWithoutWww || candidateHost === `www.${configuredWithoutWww}`) &&
    (configuredHost === configuredWithoutWww || configuredHost === `www.${configuredWithoutWww}`)
  );
}

function forwardedOrigin(request: NextRequest): string | null {
  if (process.env.TRUST_PROXY_HEADERS !== "true") return null;

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();

  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();

  if (!forwardedHost || !["http", "https"].includes(forwardedProto || "")) {
    return null;
  }

  // Evita aceitar hosts com caracteres inesperados vindos de um proxy
  // mal configurado. A URL completa ainda passa pela normalização.
  return normalizeOrigin(`${forwardedProto}://${forwardedHost}`);
}

/**
 * Retorna a origem pública que o servidor considera canônica.
 *
 * Importante:
 * - nunca usa Origin do cliente como valor confiável;
 * - em produção, NEXT_PUBLIC_APP_URL é a referência principal;
 * - NEXT_PUBLIC_SITE_URL/CSRF_ALLOWED_ORIGINS permitem aliases públicos
 *   explicitamente configurados;
 * - atrás de proxy confiável, o X-Forwarded-Host pode representar a URL
 *   pública, mas somente quando ele pertence ao mesmo host configurado;
 * - www e raiz são tratados como aliases do mesmo domínio, não como
 *   subdomínios arbitrários.
 */
export function getExpectedRequestOrigin(request: NextRequest): string {
  const configured = configuredOrigins();

  if (configured.length > 0) {
    const forwarded = forwardedOrigin(request);

    if (forwarded) {
      const forwardedUrl = new URL(forwarded);

      const matchingConfigured = configured.find((origin) => {
        const configuredUrl = new URL(origin);

        if (forwardedUrl.protocol !== configuredUrl.protocol) return false;

        return isEquivalentPublicHost(forwardedUrl, configuredUrl);
      });

      if (matchingConfigured) return forwarded;
    }

    return configured[0];
  }

  return forwardedOrigin(request) || normalizeOrigin(request.nextUrl.origin) || request.nextUrl.origin;
}

function isAllowedOrigin(origin: string, request: NextRequest): boolean {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;

  const allowed = configuredOrigins();

  if (allowed.length === 0) {
    const expected = normalizeOrigin(getExpectedRequestOrigin(request));
    return normalized === expected;
  }

  const candidate = new URL(normalized);

  return allowed.some((configuredOrigin) => {
    const configured = new URL(configuredOrigin);

    if (candidate.protocol !== configured.protocol) return false;

    return candidate.origin === configured.origin || isEquivalentPublicHost(candidate, configured);
  });
}

export function sameOriginRequest(request: NextRequest): OriginCheckResult {
  const expectedOrigin = getExpectedRequestOrigin(request);

  const origin = request.headers.get("origin");
  if (origin) {
    return {
      allowed: isAllowedOrigin(origin, request),
      expectedOrigin,
      receivedOrigin: origin,
    };
  }

  const referer = request.headers.get("referer");
  if (referer) {
    const refererOrigin = normalizeOrigin(referer);

    return {
      allowed: Boolean(refererOrigin && isAllowedOrigin(refererOrigin, request)),
      expectedOrigin,
      receivedOrigin: referer,
    };
  }

  // Navegadores modernos enviam Origin ou Referer em praticamente todas
  // as mutações relevantes. Quando ambos estão ausentes, não inventamos
  // uma origem: SameSite=Strict continua protegendo o cookie e clientes
  // server-to-server continuam funcionando.
  return {
    allowed: true,
    expectedOrigin,
    receivedOrigin: null,
  };
}

export function securityHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.headers.set("X-XSS-Protection", "0");
  response.headers.set("Cache-Control", "no-store");
  if (process.env.NODE_ENV === "production") {
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  return response;
}

export function generateCancelToken(): string {
  return randomBytes(32).toString("hex");
}

export const AUTH_TTLS = {
  SESSION_TTL_SECONDS,
  REMEMBER_TTL_SECONDS,
  DEMO_TTL_SECONDS,
};

export { createHash };
