import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { clientIpFrom, hashToken, securityHeaders } from "@/lib/security";
import { parseJson, passwordSchema } from "@/lib/api-validation";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { revokeAllSessions } from "@/lib/auth";
import bcrypt from "bcryptjs";
import { z } from "zod";

const Schema = z.object({ token: z.string().min(32).max(256), password: passwordSchema }).strict();

export async function POST(request: NextRequest) {
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const parsed = await parseJson(request, Schema);
  if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
  const { token, password } = parsed.data;
  const limits = await consumeAuthRateLimit([`reset-password-ip:${clientIpFrom(request)}`, `reset-password-token:${hashToken(token)}`], 5);
  if (!limits.ok) {
    return securityHeaders(NextResponse.json({ error: "Muitas solicitações. Aguarde antes de tentar novamente." }, { status: 429, headers: { "Retry-After": String(limits.retryAfterSec) } }));
  }
  if (Buffer.byteLength(password, "utf8") > 72) return securityHeaders(NextResponse.json({ error: "A senha é longa demais. Use no máximo 72 bytes." }, { status: 400 }));

  const client = await pool.connect();
  let memberId: string | null = null;
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(
      `SELECT id, member_id FROM password_reset_tokens
        WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
        LIMIT 1 FOR UPDATE`,
      [hashToken(token)]
    );
    const reset = rows[0];
    if (!reset) {
      await client.query("ROLLBACK");
      return securityHeaders(NextResponse.json({ error: "Este link é inválido ou expirou." }, { status: 400 }));
    }
    memberId = reset.member_id;
    const passwordHash = await bcrypt.hash(password, 12);
    await client.query(
      `UPDATE account_users SET password_hash = $1, password_changed_at = NOW() WHERE id = $2 AND is_active = true`,
      [passwordHash, memberId]
    );
    await client.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE member_id = $1 AND used_at IS NULL`, [memberId]);
    await client.query(`UPDATE auth_sessions SET revoked_at = NOW() WHERE member_id = $1 AND revoked_at IS NULL`, [memberId]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[reset-password]", error);
    return securityHeaders(NextResponse.json({ error: "Não foi possível redefinir sua senha." }, { status: 500 }));
  } finally {
    client.release();
  }


  return securityHeaders(NextResponse.json({ success: true, message: "Senha redefinida com sucesso. Faça login com sua nova senha." }));
}
