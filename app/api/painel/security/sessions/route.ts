import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { requireAuth } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { hashToken, readSessionToken, securityHeaders } from "@/lib/security";

export async function GET(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelSensitive, rateLimitDimensions(request,
    { type: "user", value: auth.user.userId! },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const token = readSessionToken(request);
  const currentHash = token ? hashToken(token) : "";
  const { rows } = await pool.query(
    `SELECT id, created_at, last_seen_at, expires_at, ip_address, user_agent,
            (token_hash = $2) AS current
       FROM auth_sessions
      WHERE member_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
      ORDER BY last_seen_at DESC`,
    [auth.user.userId, currentHash]
  );
  return securityHeaders(NextResponse.json({ sessions: rows }));
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception", "staff"]);
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelSensitive, rateLimitDimensions(request,
    { type: "user", value: auth.user.userId! },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  await pool.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE member_id = $1 AND revoked_at IS NULL`, [auth.user.userId]);
  return securityHeaders(NextResponse.json({ success: true, message: "Todas as sessões foram encerradas. Faça login novamente." }));
}
