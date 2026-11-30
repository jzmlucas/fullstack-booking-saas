import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { pool } from "@/lib/db";
import { requireAuth, createAuthSession } from "@/lib/auth";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
import { applySessionCookie } from "@/lib/auth";
import { parseJson, passwordSchema } from "@/lib/api-validation";
import { securityHeaders } from "@/lib/security";

const Schema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: passwordSchema }).strict();

export async function POST(request: NextRequest) {
  const auth = await requireAuth(request, ["owner", "reception", "staff"], { allowBilling: true });
  if ("errorResponse" in auth) return auth.errorResponse;
  const rate = await enforceRateLimit(request, RATE_LIMITS.panelSensitive, rateLimitDimensions(request,
    { type: "user", value: auth.user.id },
    { type: "tenant", value: auth.user.tenantId }
  ));
  if (!rate.allowed) return rateLimitResponse(rate);
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));

  const parsed = await parseJson(request, Schema);
  if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
  const { currentPassword, newPassword } = parsed.data;
  if (Buffer.byteLength(newPassword, "utf8") > 72) return securityHeaders(NextResponse.json({ error: "A nova senha é longa demais." }, { status: 400 }));
  if (currentPassword === newPassword) return securityHeaders(NextResponse.json({ error: "A nova senha deve ser diferente da atual." }, { status: 400 }));

  const { rows } = await pool.query(`SELECT password_hash FROM account_users WHERE id = $1 AND is_active = true`, [auth.user.userId]);
  const hash = rows[0]?.password_hash;
  const ok = hash ? await bcrypt.compare(currentPassword, hash).catch(() => false) : false;
  if (!ok) return securityHeaders(NextResponse.json({ error: "Senha atual incorreta." }, { status: 401 }));

  const passwordHash = await bcrypt.hash(newPassword, 12);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(`UPDATE account_users SET password_hash = $1, password_changed_at = NOW() WHERE id = $2 AND password_hash = $3 AND is_active = true RETURNING id`, [passwordHash, auth.user.userId, hash]);
    if (!updated.rows[0]) {
      await client.query("ROLLBACK");
      return securityHeaders(NextResponse.json({ error: "Sua senha foi alterada em outra sessão. Faça login novamente." }, { status: 409 }));
    }
    await client.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE member_id = $1 AND revoked_at IS NULL`, [auth.user.userId]);
    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return securityHeaders(NextResponse.json({ error: "Não foi possível alterar a senha." }, { status: 500 }));
  } finally {
    client.release();
  }
  const freshSession = await createAuthSession(auth.user, request, { remember: false });
  const response = NextResponse.json({ success: true, message: "Senha alterada. As outras sessões foram encerradas." });
  await applySessionCookie(response, freshSession, { remember: false });
  return securityHeaders(response);
}
