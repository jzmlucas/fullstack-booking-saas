import { NextRequest, NextResponse } from "next/server";
import { pool } from "./db";
import { hashToken, readSessionToken } from "./security";

export async function getAccountSession(request: NextRequest) {
  if (!pool) return null;
  const token = readSessionToken(request);
  if (!token || token.length < 40 || token.length > 256) return null;
  const { rows } = await pool.query(
    `SELECT u.id AS user_id, u.name, u.email,
      a.id AS account_id, a.document, a.establishment_limit, a.additional_establishment_slots, a.trial_used_at,
      s.is_demo, t.slug AS session_tenant_slug
    FROM auth_sessions s JOIN account_users u ON u.id=s.member_id
    LEFT JOIN accounts a ON a.owner_user_id=u.id
    LEFT JOIN tenants t ON t.id=s.tenant_id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()
      AND u.is_active=true AND u.email_verified=true
      AND (s.is_demo=false OR t.demo_expires_at>now()) LIMIT 1`,
    [hashToken(token)],
  );
  return rows[0] || null;
}
export async function requireAccount(request: NextRequest): Promise<{ user: NonNullable<Awaited<ReturnType<typeof getAccountSession>>> } | { errorResponse: NextResponse }> {
  const user = await getAccountSession(request);
  if (!user)
    return {
      errorResponse: NextResponse.json(
        { error: "Faça login novamente." },
        { status: 401 },
      ),
    };
  return { user };
}
export async function listEstablishments(userId: string) {
  if (!pool) throw new Error("PostgreSQL obrigatório.");
  const { rows } = await pool.query(
    `SELECT t.id,t.slug,t.name,t.plan,t.subscription_status,t.trial_ends_at,
      t.paid_until,t.promotional_access_until,t.past_due_since,t.current_period_end,t.asaas_subscription_id,t.timezone,m.role
    FROM tenant_members m JOIN tenants t ON t.id=m.tenant_id
    WHERE m.user_id=$1 AND m.is_active=true ORDER BY t.created_at,t.id`,
    [userId],
  );
  return rows;
}
