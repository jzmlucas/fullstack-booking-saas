import bcrypt from "bcryptjs";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { clientIpFrom, securityHeaders } from "@/lib/security";
import { consumeAuthRateLimit } from "@/lib/auth-rate-limit";
import { CLUB_CUSTOMER_COOKIE, clubCustomerCookieOptions, clubCpfHash, createClubCustomerSession, normalizeClubCpf } from "@/lib/club-customer-account";
import { CLUB_PORTAL_COOKIE, clubPortalCookieOptions } from "@/lib/club-portal";

const schema = z.object({ cpf: z.string().min(11).max(18), password: z.string().min(1).max(72) }).strict();
const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }));

export async function POST(req: NextRequest) {
  if (!pool) return reply({ error: "Serviço indisponível." }, 503);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: "Confira CPF e senha." }, 400);
  const cpf = normalizeClubCpf(parsed.data.cpf);
  if (!cpf) return reply({ error: "CPF inválido." }, 400);
  const hash = clubCpfHash(cpf);
  const limit = await consumeAuthRateLimit([`club-account-login-ip:${clientIpFrom(req)}`, `club-account-login-cpf:${hash}`], 5);
  if (!limit.ok) return reply({ error: "Aguarde antes de tentar novamente." }, 429);
  const found = await pool.query(`SELECT id,name,password_hash,temporary_password_hash,temporary_password_expires_at,must_change_password
    FROM club_customer_accounts WHERE cpf_lookup_hash=$1`, [hash]);
  const account = found.rows[0];
  if (!account) return reply({ error: "CPF ou senha incorretos." }, 401);

  const hasActiveTemporaryPassword = Boolean(account.temporary_password_hash && account.temporary_password_expires_at && new Date(account.temporary_password_expires_at).getTime() > Date.now());
  if (hasActiveTemporaryPassword) {
    const temporaryPasswordMatches = await bcrypt.compare(parsed.data.password, account.temporary_password_hash);
    if (!temporaryPasswordMatches) return reply({ error: "CPF ou senha incorretos." }, 401);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const authorizedChange = await client.query(`UPDATE club_customer_accounts
        SET must_change_password=true,updated_at=NOW()
        WHERE id=$1 AND temporary_password_hash=$2 AND temporary_password_expires_at>NOW()
        RETURNING id`, [account.id, account.temporary_password_hash]);
      if (!authorizedChange.rowCount) {
        await client.query("ROLLBACK");
        return reply({ error: "A senha temporária expirou. Solicite outra." }, 401);
      }
      await client.query(`UPDATE club_customer_sessions SET revoked_at=NOW() WHERE account_id=$1 AND revoked_at IS NULL`, [account.id]);
      await client.query(`UPDATE club_portal_sessions cps SET revoked_at=NOW()
        FROM club_customer_tenant_links l
        WHERE l.account_id=$1 AND cps.tenant_id=l.tenant_id AND cps.customer_id=l.customer_id
          AND cps.revoked_at IS NULL`, [account.id]);
      await client.query("COMMIT");
    } catch {
      await client.query("ROLLBACK").catch(() => {});
      return reply({ error: "Não foi possível entrar. Tente novamente." }, 500);
    } finally { client.release(); }

    const ttlSeconds = 60 * 60;
    const token = await createClubCustomerSession(pool, account.id, ttlSeconds);
    const response = reply({ authenticated: true, name: account.name, mustChangePassword: true });
    response.cookies.set(CLUB_CUSTOMER_COOKIE, token, { ...clubCustomerCookieOptions, maxAge: ttlSeconds });
    response.cookies.set(CLUB_PORTAL_COOKIE, "", { ...clubPortalCookieOptions, maxAge: 0 });
    return response;
  }

  if (account.must_change_password) {
    return reply({ error: "A senha temporária expirou. Solicite outra para continuar." }, 401);
  }
  if (account.temporary_password_hash) {
    await pool.query(`UPDATE club_customer_accounts SET temporary_password_hash=NULL,temporary_password_expires_at=NULL
      WHERE id=$1 AND temporary_password_expires_at<=NOW()`, [account.id]);
  }
  if (!await bcrypt.compare(parsed.data.password, account.password_hash)) return reply({ error: "CPF ou senha incorretos." }, 401);
  const mustChangePassword = account.must_change_password === true;
  const ttlSeconds = mustChangePassword ? 60 * 60 : undefined;
  const token = await createClubCustomerSession(pool, account.id, ttlSeconds);
  const response = reply({ authenticated: true, name: account.name, mustChangePassword: account.must_change_password === true });
  response.cookies.set(CLUB_CUSTOMER_COOKIE, token, ttlSeconds ? { ...clubCustomerCookieOptions, maxAge: ttlSeconds } : clubCustomerCookieOptions);
  response.cookies.set(CLUB_PORTAL_COOKIE, "", { ...clubPortalCookieOptions, maxAge: 0 });
  return response;
}
