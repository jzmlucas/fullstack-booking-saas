import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { pool } from '@/lib/db';

export const CLUB_PORTAL_COOKIE = 'folhaagenda_club_portal';
export const newClubPortalToken = () => randomBytes(32).toString('base64url');
export const hashClubPortalToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const validClubPortalToken = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
export const clubPortalCookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/', maxAge: 60 * 60 * 24 * 7 };

export async function clubPortalIdentity(req: NextRequest, expectedTenantId?: string): Promise<{tenantId:string;customerId:string}|null> {
  if (expectedTenantId) {
    const { clubCustomerIdentity, linkedClubCustomer } = await import("./club-customer-account");
    const account = await clubCustomerIdentity(req);
    if (account && pool) {
      const customerId = await linkedClubCustomer(pool, account.id, expectedTenantId);
      return customerId ? {tenantId:expectedTenantId,customerId} : null;
    }
  }
  const token = req.cookies.get(CLUB_PORTAL_COOKIE)?.value;
  if (!pool || !validClubPortalToken(token)) return null;
  const {rows} = await pool.query(`SELECT tenant_id, customer_id FROM club_portal_sessions
    WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`, [hashClubPortalToken(token)]);
  if (!rows[0] || expectedTenantId && rows[0].tenant_id !== expectedTenantId) return null;
  return {tenantId:rows[0].tenant_id,customerId:rows[0].customer_id};
}
