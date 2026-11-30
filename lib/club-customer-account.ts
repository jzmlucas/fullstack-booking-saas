import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import type { Pool } from "pg";
import { pool } from "./db";
import { isValidCpf, normalizeCpfCnpj } from "./document";
import { decryptSecret, encryptSecret } from "./secret-box";
import { hashClubPortalToken, newClubPortalToken, validClubPortalToken } from "./club-portal";
import { normalizePhoneE164 } from "./utils";

export const CLUB_CUSTOMER_COOKIE = "folhaagenda_club_customer";
export const clubCustomerCookieOptions = {
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const,
  path: "/", maxAge: 60 * 60 * 24 * 30,
};

export function normalizeClubCpf(value: string): string | null {
  const cpf = normalizeCpfCnpj(value);
  return isValidCpf(cpf) ? cpf : null;
}

export function normalizeClubWhatsapp(value: string): string | null {
  const phone = normalizePhoneE164(value);
  return /^\+55\d{11}$/.test(phone) ? phone : null;
}

export function clubCpfHash(cpf: string): string {
  const secret = process.env.APP_ENCRYPTION_KEY;
  if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) throw new Error("APP_ENCRYPTION_KEY inválida");
  return createHmac("sha256", Buffer.from(secret, "hex")).update(`club-cpf:${cpf}`).digest("hex");
}

export async function createClubCustomerSession(pool: Pool, accountId: string, ttlSeconds = 60 * 60 * 24 * 30) {
  const token = newClubPortalToken();
  await pool.query(`INSERT INTO club_customer_sessions(account_id,token_hash,expires_at)
    VALUES($1,$2,NOW()+($3 * INTERVAL '1 second'))`, [accountId, hashClubPortalToken(token), ttlSeconds]);
  return token;
}

export async function clubCustomerIdentity(req: NextRequest, options?: { allowPasswordChange?: boolean }): Promise<{id:string;name:string;whatsapp:string;cpf:string;mustChangePassword:boolean}|null> {
  const token = req.cookies.get(CLUB_CUSTOMER_COOKIE)?.value;
  if (!validClubPortalToken(token)) return null;
  if (!pool) return null;
  const result = await pool.query(`SELECT a.id,a.name,a.whatsapp,a.cpf_ciphertext,a.must_change_password
    FROM club_customer_sessions s JOIN club_customer_accounts a ON a.id=s.account_id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW() LIMIT 1`, [hashClubPortalToken(token)]);
  if (!result.rows[0]) return null;
  const account = result.rows[0];
  const mustChangePassword = account.must_change_password === true;
  if (mustChangePassword && !options?.allowPasswordChange) return null;
  return {id:account.id,name:account.name,whatsapp:account.whatsapp,cpf:decryptSecret(account.cpf_ciphertext),mustChangePassword};
}

export async function linkedClubCustomer(pool: Pool, accountId: string, tenantId: string): Promise<string|null> {
  const result = await pool.query(`SELECT customer_id FROM club_customer_tenant_links WHERE tenant_id=$1 AND account_id=$2`, [tenantId,accountId]);
  return result.rows[0]?.customer_id || null;
}

/** Existing customer records require assisted identity verification before they are linked. */
export async function provisionClubCustomer(pool: Pool, account: {id:string;name:string;whatsapp:string}, tenantId: string): Promise<string> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const linked = await client.query(`SELECT customer_id FROM club_customer_tenant_links WHERE tenant_id=$1 AND account_id=$2 FOR UPDATE`, [tenantId,account.id]);
    if (linked.rows[0]) { await client.query("COMMIT"); return linked.rows[0].customer_id; }
    const existing = await client.query(`SELECT id FROM customers WHERE tenant_id=$1 AND phone=$2 FOR UPDATE`, [tenantId,account.whatsapp]);
    if (existing.rowCount) throw new Error("CUSTOMER_PHONE_ALREADY_EXISTS");
    const created = await client.query(`INSERT INTO customers(tenant_id,name,phone,consent_messages)
      VALUES($1,$2,$3,false) ON CONFLICT (tenant_id,phone) DO NOTHING RETURNING id`, [tenantId,account.name,account.whatsapp]);
    const customerId = created.rows[0]?.id as string | undefined;
    if (!customerId) throw new Error("CUSTOMER_PHONE_ALREADY_EXISTS");
    await client.query(`INSERT INTO club_customer_tenant_links(tenant_id,customer_id,account_id) VALUES($1,$2,$3)`, [tenantId,customerId,account.id]);
    await client.query("COMMIT");
    return customerId;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { client.release(); }
}

export const protectClubCpf = encryptSecret;
