import { randomBytes, createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

type Db = Pick<Pool | PoolClient, 'query'>;
export const newQrChallenge = () => randomBytes(32).toString('base64url');
export const hashQrChallenge = (token: string) => createHash('sha256').update(token).digest('hex');
export const validQrChallenge = (token: unknown): token is string => typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token);

/** Issue a short-lived, one-use token for the authenticated holder only. */
export async function issueClubQr(db: Db, tenantId: string, customerId: string, subscriptionId: string) {
  const result = await db.query(`SELECT s.id, COALESCE(a.qr_ttl_seconds,60) AS ttl
    FROM club_subscriptions s
    LEFT JOIN club_access_settings a ON a.tenant_id=s.tenant_id
    WHERE s.tenant_id=$1 AND s.customer_id=$2 AND s.id=$3
      AND s.status IN ('active','cancel_at_period_end')
      AND s.period_start <= NOW() AND s.period_end > NOW()
      AND COALESCE(a.qr_enabled,true)=true`, [tenantId, customerId, subscriptionId]);
  if (!result.rowCount) return null;
  const ttl = Math.min(300, Math.max(15, Number(result.rows[0].ttl) || 60));
  const token = newQrChallenge();
  await db.query(`INSERT INTO club_access_challenges (tenant_id,subscription_id,token_hash,expires_at)
    VALUES ($1,$2,$3,NOW()+($4 * INTERVAL '1 second'))`, [tenantId, subscriptionId, hashQrChallenge(token), ttl]);
  return { token, expiresInSeconds: ttl };
}

/** Atomically redeem challenge and record an accepted check-in within the same transaction. */
export async function redeemClubQr(client: PoolClient, tenantId: string, token: string, actorId: string) {
  const result = await client.query(`SELECT c.id, c.subscription_id
    FROM club_access_challenges c
    JOIN club_subscriptions s ON s.tenant_id=c.tenant_id AND s.id=c.subscription_id
    LEFT JOIN club_access_settings a ON a.tenant_id=c.tenant_id
    WHERE c.tenant_id=$1 AND c.token_hash=$2 AND c.used_at IS NULL AND c.expires_at > NOW()
      AND s.status IN ('active','cancel_at_period_end')
      AND s.period_start <= NOW() AND s.period_end > NOW()
      AND COALESCE(a.qr_enabled,true)=true
    FOR UPDATE OF c`, [tenantId, hashQrChallenge(token)]);
  if (!result.rowCount) return null;
  const challenge = result.rows[0];
  await client.query('UPDATE club_access_challenges SET used_at=NOW() WHERE tenant_id=$1 AND id=$2', [tenantId, challenge.id]);
  const saved = await client.query(`INSERT INTO club_checkins (tenant_id,subscription_id,method,status,actor_id)
    VALUES ($1,$2,'qr','accepted',$3) RETURNING id,created_at`, [tenantId, challenge.subscription_id, actorId]);
  return { checkinId: saved.rows[0].id, subscriptionId: challenge.subscription_id, checkedInAt: saved.rows[0].created_at };
}
