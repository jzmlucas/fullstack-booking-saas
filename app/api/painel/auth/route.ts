import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { getAccessState } from "@/lib/billing-access";
import {
  applyLogoutCookie,
  applySessionCookie,
  createAuthSession,
  getSessionFromRequest,
  revokeCurrentSession,
} from "@/lib/auth";
import {
  clientIpFrom,
  securityHeaders,
  readSessionToken,
} from "@/lib/security";
import {
  checkAuthRateLimit,
  clearAuthFailures,
  recordAuthFailure,
} from "@/lib/auth-rate-limit";
import { emailSchema, parseJson } from "@/lib/api-validation";
import {
  enforceRateLimit,
  rateLimitResponse,
  rateLimitDimensions,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { apiInternalError } from "@/lib/api-response";

const loginPasswordSchema = z.string().min(1).max(72);

const LoginSchema = z
  .object({
    email: emailSchema,
    password: loginPasswordSchema,
    remember: z.boolean().optional().default(false),
  })
  .strict();

// Hash bcrypt válido usado apenas para equalizar o custo do caminho de e-mail inexistente.
// Nunca é aceito como senha de nenhuma conta.
const DUMMY_BCRYPT_HASH =
  "$2b$12$T5P.Xn8lnk20b8NNWSldn.2uaKd9rsd7HS6Lqy0kSBStoTHGmRaq6";

function unauthorized(message = "E-mail ou senha incorretos.") {
  return securityHeaders(
    NextResponse.json({ error: message }, { status: 401 }),
  );
}

export async function GET(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return securityHeaders(
      NextResponse.json({ authenticated: false }, { status: 401 }),
    );
  }

  if (!pool)
    return securityHeaders(
      NextResponse.json(
        { error: "Autenticação indisponível." },
        { status: 503 },
      ),
    );

  const { rows } = await pool.query(
    `SELECT id, slug, name, description, logo_url, primary_color, theme_preset,
            (public_logo_webp IS NOT NULL) AS has_public_logo, public_logo_updated_at,
            timezone, plan, subscription_status, trial_ends_at, paid_until, promotional_access_until, past_due_since,
            current_period_start, current_period_end, asaas_customer_id, asaas_subscription_id,
            slot_step_minutes, min_lead_hours, max_lead_days, created_at, updated_at,
            COALESCE(is_demo, false) AS is_demo, demo_expires_at
       FROM tenants WHERE id = $1`,
    [session.tenantId],
  );
  const tenant = rows[0];
  if (!tenant) {
    const res = NextResponse.json(
      { authenticated: false, error: "Estabelecimento não encontrado." },
      { status: 401 },
    );
    applyLogoutCookie(res);
    await revokeCurrentSession(request).catch(() => {});
    return securityHeaders(res);
  }

  if (
    tenant.is_demo &&
    tenant.demo_expires_at &&
    new Date(tenant.demo_expires_at) <= new Date()
  ) {
    const res = NextResponse.json(
      { authenticated: false, error: "Demo expirada." },
      { status: 401 },
    );
    await revokeCurrentSession(request).catch(() => {});
    applyLogoutCookie(res);
    return securityHeaders(res);
  }

  const access = getAccessState(
    tenant,
    new Date(),
    tenant.timezone || "America/Sao_Paulo",
  );
  return securityHeaders(
    NextResponse.json(
      { authenticated: true, user: session, tenant, access },
      { status: access.allowed ? 200 : 402 },
    ),
  );
}

export async function POST(request: NextRequest) {
  if (!pool)
    return securityHeaders(
      NextResponse.json(
        { error: "Não foi possível entrar agora. Tente novamente em instantes." },
        { status: 503 },
      ),
    );

  const ip = clientIpFrom(request);
  const parsed = await parseJson(request, LoginSchema);
  if (!parsed.ok)
    return securityHeaders(
      NextResponse.json({ error: parsed.error }, { status: 400 }),
    );
  const { email, password, remember } = parsed.data;
  if (Buffer.byteLength(password, "utf8") > 72)
    return securityHeaders(
      NextResponse.json(
        { error: "E-mail ou senha incorretos." },
        { status: 401 },
      ),
    );

  const ipLimit = await checkAuthRateLimit([`ip:${ip}`], 20);
  if (!ipLimit.ok) {
    return securityHeaders(
      NextResponse.json(
        {
          error:
            "Muitas tentativas de login. Aguarde antes de tentar novamente.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(ipLimit.retryAfterSec) },
        },
      ),
    );
  }
  const limits = await checkAuthRateLimit([`email-ip:${email}:${ip}`], 10);
  if (!limits.ok) {
    return securityHeaders(
      NextResponse.json(
        {
          error:
            "Muitas tentativas de login. Aguarde antes de tentar novamente.",
        },
        {
          status: 429,
          headers: { "Retry-After": String(limits.retryAfterSec) },
        },
      ),
    );
  }

  try {
    // Evita manter uma sessão anterior no mesmo navegador após novo login.
    if (readSessionToken(request))
      await revokeCurrentSession(request).catch(() => {});

    const { rows } = await pool.query(
      `SELECT COALESCE(m.id,u.id) AS id, u.id AS user_id, t.account_id, m.tenant_id, u.name, u.email, u.password_hash, COALESCE(m.role,'owner') AS role, (COALESCE(m.is_active,true) AND u.is_active) AS is_active, u.email_verified,
              t.slug AS tenant_slug, t.name AS tenant_name,
              t.subscription_status, t.trial_ends_at, t.paid_until, t.promotional_access_until, t.past_due_since, t.current_period_end,
              t.asaas_subscription_id, t.timezone,
              COALESCE(t.is_demo, false) AS is_demo, t.demo_expires_at
         FROM account_users u
         LEFT JOIN tenant_members m ON m.user_id = u.id AND m.is_active = true
         LEFT JOIN tenants t ON t.id = m.tenant_id
        WHERE LOWER(u.email) = $1
        ORDER BY m.is_active DESC, m.created_at, m.id
        LIMIT 1`,
      [email],
    );

    const member = rows[0];
    const hash =
      member?.password_hash && member.password_hash.startsWith("$2")
        ? member.password_hash
        : DUMMY_BCRYPT_HASH;
    const passwordOk = await bcrypt.compare(password, hash).catch(() => false);

    if (!member || !member.is_active || !passwordOk) {
      await recordAuthFailure([`ip:${ip}`, `email-ip:${email}:${ip}`]);
      return unauthorized();
    }

    if (!member.email_verified) {
      return securityHeaders(
        NextResponse.json(
          {
            error: "Confirme seu e-mail antes de entrar.",
            code: "EMAIL_NOT_VERIFIED",
            email: member.email,
          },
          { status: 403 },
        ),
      );
    }

    if (
      member.is_demo &&
      member.demo_expires_at &&
      new Date(member.demo_expires_at) <= new Date()
    ) {
      await recordAuthFailure([`ip:${ip}`, `email-ip:${email}:${ip}`]);
      return unauthorized();
    }

    const sessionUser = {
      id: member.id,
      userId: member.user_id,
      accountId: member.account_id,
      tenantId: member.tenant_id || "",
      name: member.name,
      email: member.email,
      role: member.role,
      tenantSlug: member.tenant_slug,
      tenantName: member.tenant_name,
      isDemo: member.is_demo,
    } as const;

    await pool.query(
      `UPDATE account_users SET last_login_at = NOW(), last_login_ip = $2 WHERE id = $1`,
      [member.user_id, ip],
    );
    await clearAuthFailures(email, ip);

    const token = await createAuthSession(sessionUser, request, {
      remember,
      demo: member.is_demo,
    });
    const access = getAccessState(
      member,
      new Date(),
      member.timezone || "America/Sao_Paulo",
    );
    const response = NextResponse.json({
      success: true,
      user: sessionUser,
      access,
      redirectUrl: "/painel",
    });
    await applySessionCookie(response, token, {
      remember,
      demo: member.is_demo,
    });
    return securityHeaders(response);
  } catch (err: any) {
    const requestId = request.headers.get("x-request-id") || "sem-id";
    console.error("[auth POST]", {
      requestId,
      message: err?.message,
      code: err?.code,
      detail: err?.detail,
      stack: err?.stack,
    });
    const response = apiInternalError(
      request,
      "O serviço de autenticação encontrou um erro interno. Tente novamente em alguns instantes.",
    );
    response.headers.set("X-Error-Code", "AUTH_INTERNAL_ERROR");
    return response;
  }
}

export async function DELETE(request: NextRequest) {
  await revokeCurrentSession(request).catch(() => {});
  const response = NextResponse.json({
    success: true,
    message: "Sessão encerrada.",
  });
  applyLogoutCookie(response);
  return securityHeaders(response);
}
