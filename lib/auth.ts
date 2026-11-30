import { NextRequest, NextResponse } from "next/server";
import { pool } from "./db";
import { UserRole } from "./types";
import { getAccessState, AccessState } from "./billing-access";
import {
  clearSessionCookie,
  clientIpFrom,
  createOpaqueToken,
  hashToken,
  readSessionToken,
  setSessionCookie,
  AUTH_TTLS,
} from "./security";

export interface SessionUser {
  id: string;
  userId?: string;
  accountId?: string;
  tenantId: string;
  name: string;
  email: string;
  role: UserRole;
  tenantSlug: string;
  tenantName: string;
  isDemo?: boolean;
  billingAccess?: AccessState;
}

const VALID_ROLES: UserRole[] = ["owner", "reception", "staff"];

function assertRole(role: string): role is UserRole {
  return VALID_ROLES.includes(role as UserRole);
}

export async function createAuthSession(
  user: SessionUser,
  request: NextRequest,
  options?: { remember?: boolean; demo?: boolean },
): Promise<string> {
  if (!pool) throw new Error("PostgreSQL é obrigatório para autenticação.");

  await pool.query(
    `DELETE FROM auth_sessions WHERE member_id = $1 AND (expires_at <= NOW() OR revoked_at IS NOT NULL)`,
    [user.userId || user.id],
  );
  const token = createOpaqueToken(32);
  const ttl = options?.demo
    ? AUTH_TTLS.DEMO_TTL_SECONDS
    : options?.remember
      ? AUTH_TTLS.REMEMBER_TTL_SECONDS
      : AUTH_TTLS.SESSION_TTL_SECONDS;

  await pool.query(
    `INSERT INTO auth_sessions
      (member_id, tenant_id, token_hash, expires_at, ip_address, user_agent, is_demo)
     VALUES ($1, $2, $3, NOW() + ($4 * INTERVAL '1 second'), $5, $6, $7)`,
    [
      user.userId || user.id,
      user.tenantId || null,
      hashToken(token),
      ttl,
      clientIpFrom(request),
      request.headers.get("user-agent")?.slice(0, 1000) || null,
      Boolean(options?.demo || user.isDemo),
    ],
  );

  return token;
}

export async function getSessionFromRequest(
  request: NextRequest,
): Promise<SessionUser | null> {
  if (!pool) return null;
  const token = readSessionToken(request);
  if (!token || token.length < 40 || token.length > 256) return null;

  const { rows } = await pool.query(
    `SELECT s.id AS session_id, m.id AS member_id, t.id AS tenant_id,
            u.id AS user_id, t.account_id, s.expires_at, s.last_seen_at,
            u.name, u.email, m.role, m.is_active,
            t.slug AS tenant_slug, t.name AS tenant_name,
            t.subscription_status, t.trial_ends_at, t.paid_until, t.promotional_access_until, t.past_due_since,
            t.current_period_end, t.asaas_subscription_id, t.timezone,
            COALESCE(t.is_demo, false) AS is_demo, t.demo_expires_at
       FROM auth_sessions s
       JOIN account_users u ON u.id = s.member_id AND u.is_active = true AND u.email_verified = true
       JOIN tenant_members m ON m.user_id = u.id AND m.is_active = true
       JOIN tenants t ON t.id = m.tenant_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > NOW()
        AND (($2::text IS NOT NULL AND t.slug = $2) OR ($2::text IS NULL AND t.id = s.tenant_id))
      LIMIT 1`,
    [hashToken(token), request.headers.get("x-establishment-slug") || null],
  );

  const row = rows[0];
  if (!row || !assertRole(row.role)) return null;

  if (
    row.is_demo &&
    row.demo_expires_at &&
    new Date(row.demo_expires_at) <= new Date()
  ) {
    await pool
      .query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE id = $1`, [
        row.session_id,
      ])
      .catch(() => {});
    return null;
  }

  // Evita uma escrita a cada request: atualiza a presença no máximo a cada 5 minutos.
  if (new Date(row.last_seen_at).getTime() < Date.now() - 5 * 60 * 1000) {
    await pool
      .query(`UPDATE auth_sessions SET last_seen_at = NOW() WHERE id = $1`, [
        row.session_id,
      ])
      .catch(() => {});
  }

  return {
    id: row.member_id,
    userId: row.user_id,
    accountId: row.account_id,
    tenantId: row.tenant_id,
    name: row.name,
    email: row.email,
    role: row.role,
    tenantSlug: row.tenant_slug,
    tenantName: row.tenant_name,
    isDemo: row.is_demo,
    billingAccess: getAccessState(
      row,
      new Date(),
      row.timezone || "America/Sao_Paulo",
    ),
  };
}

export async function requireAuth(
  request: NextRequest,
  allowedRoles?: UserRole[],
  options?: { allowBilling?: boolean },
): Promise<{ user: SessionUser } | { errorResponse: NextResponse }> {
  const user = await getSessionFromRequest(request);
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Não autorizado. Faça login novamente." },
        { status: 401 },
      ),
    };
  }
  if (!request.headers.get("x-establishment-slug")) {
    return {
      errorResponse: NextResponse.json(
        {
          error: "Selecione o estabelecimento.",
          code: "ESTABLISHMENT_REQUIRED",
        },
        { status: 400 },
      ),
    };
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: "Você não tem permissão para esta operação." },
        { status: 403 },
      ),
    };
  }

  if (
    !options?.allowBilling &&
    !user.isDemo &&
    user.billingAccess &&
    !user.billingAccess.allowed
  ) {
    return {
      errorResponse: NextResponse.json(
        {
          error:
            user.billingAccess.reason || "Regularize seu plano para continuar.",
          code: "BILLING_REQUIRED",
          access: user.billingAccess,
        },
        { status: 402 },
      ),
    };
  }

  return { user };
}

export function assertSameTenant(
  user: SessionUser,
  resourceTenantId: string | null | undefined,
): boolean {
  return !!resourceTenantId && resourceTenantId === user.tenantId;
}

export async function revokeCurrentSession(
  request: NextRequest,
): Promise<void> {
  if (!pool) return;
  const token = readSessionToken(request);
  if (!token) return;
  await pool.query(
    `UPDATE auth_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hashToken(token)],
  );
}

export async function revokeAllSessions(
  memberId: string,
  exceptToken?: string,
): Promise<void> {
  if (!pool) return;
  if (exceptToken) {
    await pool.query(
      `UPDATE auth_sessions SET revoked_at = NOW() WHERE member_id = $1 AND revoked_at IS NULL AND token_hash <> $2`,
      [memberId, hashToken(exceptToken)],
    );
  } else {
    await pool.query(
      `UPDATE auth_sessions SET revoked_at = NOW() WHERE member_id = $1 AND revoked_at IS NULL`,
      [memberId],
    );
  }
}

export async function applySessionCookie(
  response: NextResponse,
  token: string,
  options?: { demo?: boolean; remember?: boolean },
) {
  const ttl = options?.demo
    ? AUTH_TTLS.DEMO_TTL_SECONDS
    : options?.remember
      ? AUTH_TTLS.REMEMBER_TTL_SECONDS
      : AUTH_TTLS.SESSION_TTL_SECONDS;
  setSessionCookie(response, token, ttl);
}

export function applyLogoutCookie(response: NextResponse) {
  clearSessionCookie(response);
}
