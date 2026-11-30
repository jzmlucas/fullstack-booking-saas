import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { parseJson, passwordSchema } from "@/lib/api-validation";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { clubCustomerIdentity, CLUB_CUSTOMER_COOKIE, clubCustomerCookieOptions } from "@/lib/club-customer-account";
import { hashClubPortalToken, newClubPortalToken } from "@/lib/club-portal";

const schema = z.object({ currentPassword: z.string().min(1).max(72), newPassword: passwordSchema }).strict();

export async function POST(request: NextRequest) {
  if (!pool) return securityHeaders(NextResponse.json({ error: "Serviço indisponível." }, { status: 503 }));
  const account = await clubCustomerIdentity(request, { allowPasswordChange: true });
  if (!account) return securityHeaders(NextResponse.json({ error: "Entre novamente para alterar sua senha." }, { status: 401 }));
  const limit = await consumeAuthRateLimit([`club-password-change-ip:${clientIpFrom(request)}`, `club-password-change-account:${account.id}`], 5);
  if (!limit.ok) return securityHeaders(NextResponse.json({ error: "Muitas tentativas. Aguarde antes de tentar novamente." }, { status: 429 }));
  const parsed = await parseJson(request, schema);
  if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
  const { currentPassword, newPassword } = parsed.data;
  if (Buffer.byteLength(newPassword, "utf8") > 72) return securityHeaders(NextResponse.json({ error: "A nova senha é longa demais." }, { status: 400 }));
  if (currentPassword === newPassword) return securityHeaders(NextResponse.json({ error: "Escolha uma senha diferente da atual." }, { status: 400 }));

  const client = await pool.connect();
  const sessionToken = newClubPortalToken();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query(`SELECT password_hash,temporary_password_hash,must_change_password
      FROM club_customer_accounts WHERE id=$1 FOR UPDATE`, [account.id]);
    const currentHash = rows[0]?.must_change_password ? rows[0]?.temporary_password_hash : rows[0]?.password_hash;
    if (!rows[0] || !currentHash || !await bcrypt.compare(currentPassword, currentHash)) {
      await client.query("ROLLBACK");
      return securityHeaders(NextResponse.json({ error: "A senha atual está incorreta." }, { status: 401 }));
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await client.query(`UPDATE club_customer_accounts
      SET password_hash=$2,temporary_password_hash=NULL,temporary_password_expires_at=NULL,
          must_change_password=false,updated_at=NOW()
      WHERE id=$1`, [account.id, passwordHash]);
    await client.query(`UPDATE club_customer_sessions SET revoked_at=NOW() WHERE account_id=$1 AND revoked_at IS NULL`, [account.id]);
    await client.query(`INSERT INTO club_customer_sessions(account_id,token_hash,expires_at)
      VALUES($1,$2,NOW()+INTERVAL '30 days')`, [account.id, hashClubPortalToken(sessionToken)]);
    await client.query("COMMIT");
  } catch {
    await client.query("ROLLBACK").catch(() => {});
    return securityHeaders(NextResponse.json({ error: "Não foi possível alterar a senha." }, { status: 500 }));
  } finally { client.release(); }

  const response = securityHeaders(NextResponse.json({ success: true, mustChangePassword: false }));
  response.cookies.set(CLUB_CUSTOMER_COOKIE, sessionToken, clubCustomerCookieOptions);
  return response;
}
