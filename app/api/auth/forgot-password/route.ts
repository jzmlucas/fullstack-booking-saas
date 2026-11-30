import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/lib/db";
import { clientIpFrom, createOpaqueToken, hashToken, securityHeaders } from "@/lib/security";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { emailSchema, parseJson } from "@/lib/api-validation";
import { sendPasswordResetEmail } from "@/lib/email";
import { z } from "zod";

const Schema = z.object({ email: emailSchema }).strict();
const GENERIC_MESSAGE = "Se houver uma conta com este e-mail, enviaremos um link para redefinir sua senha.";

export async function POST(request: NextRequest) {
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço temporariamente indisponível. Tente novamente em instantes." }, { status: 503 }));
  const parsed = await parseJson(request, Schema);
  if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
  const email = parsed.data.email;
  const limits = await consumeAuthRateLimit([`reset-ip:${clientIpFrom(request)}`, `reset-email:${email}`], 3);
  if (!limits.ok) return securityHeaders(NextResponse.json({ error: "Muitas solicitações. Aguarde antes de tentar novamente." }, { status: 429, headers: { "Retry-After": String(limits.retryAfterSec) } }));

  try {
    const { rows } = await pool.query(`SELECT id, name, email FROM account_users WHERE LOWER(email) = $1 AND is_active = true LIMIT 1`, [email]);
    const member = rows[0];
    if (member) {
      const token = createOpaqueToken(32);
      await pool.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE member_id = $1 AND used_at IS NULL`, [member.id]);
      await pool.query(
        `INSERT INTO password_reset_tokens (member_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '1 hour')`,
        [member.id, hashToken(token)]
      );
      await sendPasswordResetEmail({ to: member.email, name: member.name, token });
    }
    return securityHeaders(NextResponse.json({ success: true, message: GENERIC_MESSAGE }));
  } catch (error) {
    console.error("[forgot-password]", error);
    return securityHeaders(NextResponse.json({ success: true, message: GENERIC_MESSAGE }));
  }
}
