import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import {
  BOOKING_ACTOR_COOKIE,
  bookingActorFromRequest,
  sameOriginRequest,
  securityHeaders,
  setBookingActorCookie,
} from "@/lib/security";
export function proxy(request: NextRequest) {
  // A primeira API pública já recebe um ator estável no handler. O cookie é
  // assinado e também enviado ao navegador para as próximas requisições.
  const bookingActor = request.nextUrl.pathname.startsWith("/api/public/")
    ? bookingActorFromRequest(request)
    : null;
  if (bookingActor?.token) request.cookies.set(BOOKING_ACTOR_COOKIE, bookingActor.token);
  const requestId = request.headers.get("x-request-id")?.slice(0, 100) || crypto.randomUUID();
  // O nonce é gerado por requisição e propagado para os Server Components.
  // Isso permite JSON-LD inline sem abrir script-src para unsafe-inline em produção.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const requestHeaders = new Headers(request.headers);
  if (bookingActor?.token) requestHeaders.set("cookie", request.cookies.toString());
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);

  // A CSP só é aplicada a documentos HTML (não a RSC/fetch).
  const accept = request.headers.get("accept") || "";
  const isRscRequest = request.headers.get("RSC") === "1" || request.headers.has("Next-Router-State-Tree");
  const isHtmlDocument = accept.includes("text/html") && !isRscRequest;
  const isProd = process.env.NODE_ENV === "production";

  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    // 'unsafe-eval' somente em desenvolvimento: o React/Next dev precisa dele.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isProd ? "" : " 'unsafe-eval'"}`,
    "connect-src 'self' https://challenges.cloudflare.com",
    "frame-src 'self' https://challenges.cloudflare.com",
  ].join("; ");

  // IMPORTANTE: o Next.js só aplica o nonce aos próprios scripts (hidratação,
  // chunks) quando a CSP também está presente nos headers da REQUISIÇÃO.
  // Sem isso, 'strict-dynamic' bloqueia todos os scripts e a página nunca
  // hidrata (botões não funcionam e o Turnstile não carrega).
  if (isHtmlDocument) {
    requestHeaders.set("Content-Security-Policy", csp);
  }

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  if (bookingActor?.token) setBookingActorCookie(response, bookingActor.token);
  response.headers.set("X-Request-ID", requestId);

  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  if (isHtmlDocument) {
    response.headers.set("Content-Security-Policy", csp);
  }

  if (process.env.NODE_ENV === "production") {
    response.headers.set(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload"
    );
  }

  // Bloqueia métodos estranhos em APIs
  const method = request.method;
  const pathname = request.nextUrl.pathname;
  const privateOrTransient =
    pathname.startsWith("/painel") ||
    pathname.startsWith("/api/") ||
    pathname === "/cadastro" ||
    pathname === "/esqueci-senha" ||
    pathname === "/redefinir-senha" ||
    pathname === "/verificar-email" ||
    /^\/[^/]+\/meu-agendamento\//.test(pathname);

  if (privateOrTransient) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }

  if (request.nextUrl.pathname.startsWith("/painel") && request.nextUrl.pathname !== "/painel/login") {
    const sessionCookie = request.cookies.get(process.env.NODE_ENV === "production" ? "__Host-hdm_session" : "hdm_session");
    if (!sessionCookie?.value) {
      const redirect = NextResponse.redirect(new URL("/painel/login", request.url));
      redirect.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      return redirect;
    }
  }
  if (request.nextUrl.pathname.startsWith("/api/")) {
    // Toda API pública é dinâmica. Impedir cache no Next/proxy/CDN evita que
    // disponibilidade, holds ou confirmações atravessem usuários/estabelecimentos.
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
    if (request.nextUrl.pathname.startsWith("/api/public/")) {
      response.headers.set("CDN-Cache-Control", "no-store");
      response.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
    }
    const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method);
    const isWebhook = request.nextUrl.pathname === "/api/webhooks/asaas" ||
      request.nextUrl.pathname === "/api/webhooks/clubes/asaas" ||
      request.nextUrl.pathname === "/api/webhooks/clubes/mercadopago";
    const isPublicApi = request.nextUrl.pathname.startsWith("/api/public/");
    const isLoginEndpoint = request.nextUrl.pathname === "/api/painel/auth" && request.method === "POST";
    const isLogoutEndpoint = request.nextUrl.pathname === "/api/painel/auth" && request.method === "DELETE";

    // CSRF/login policy:
    // - O login cria a sessão e, portanto, não pode depender da existência
    //   de uma sessão anterior. Ele continua sujeito à validação de origem.
    // - O logout e mutações autenticadas exigem origem same-origin quando o
    //   navegador envia Origin/Referer.
    // - APIs públicas não usam o cookie de sessão do painel como gatilho.
    // - O cookie hdm_booking_actor é apenas um identificador anônimo.
    if (isMutation && !isWebhook) {
      const originCheck = sameOriginRequest(request);

      if (!originCheck.allowed) {
        const code = isLoginEndpoint
          ? "LOGIN_ORIGIN_MISMATCH"
          : isPublicApi
            ? "PUBLIC_API_ORIGIN_MISMATCH"
            : "CSRF_ORIGIN_MISMATCH";

        return securityHeaders(
          NextResponse.json(
            {
              error: isLoginEndpoint
                ? "Não foi possível iniciar o login porque a origem da requisição não corresponde ao FolhaAgenda."
                : isPublicApi
                  ? "A requisição da agenda pública foi bloqueada por segurança. Recarregue a página e tente novamente."
                  : "A requisição foi bloqueada por segurança. Recarregue a página e tente novamente.",
              code,
              requestId,
            },
            { status: 403 }
          )
        );
      }

      // Mantemos variáveis explícitas para deixar o fluxo documentado e
      // evitar que uma futura alteração trate o login como endpoint autenticado.
      void isLoginEndpoint;
      void isLogoutEndpoint;
    }
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 1_048_576) return new NextResponse("Payload Too Large", { status: 413 });
    if (request.nextUrl.search.length > 4096) return new NextResponse("URI Too Long", { status: 414 });
  }

  if (
    request.nextUrl.pathname.startsWith("/api/") &&
    !["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"].includes(method)
  ) {
    return new NextResponse("Method Not Allowed", { status: 405 });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
