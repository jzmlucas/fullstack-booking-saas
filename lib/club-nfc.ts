import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';

const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const validNfcSecret = (value: unknown): value is string => typeof value === 'string' && /^fa_nfc_[A-Za-z0-9_-]{43}$/.test(value);

/** Basic NFC: store an unpredictable secret in an NDEF record, never a card UID. */
export async function issueBasicNfc(client: PoolClient, tenantId: string, subscriptionId: string, actorId: string) {
  const eligible = await client.query(`SELECT s.id FROM club_subscriptions s
    LEFT JOIN club_access_settings a ON a.tenant_id=s.tenant_id
    WHERE s.tenant_id=$1 AND s.id=$2 AND s.status IN ('active','cancel_at_period_end')
      AND s.period_start<=NOW() AND s.period_end>NOW() AND COALESCE(a.nfc_enabled,true)=true
    FOR UPDATE OF s`, [tenantId, subscriptionId]);
  if (!eligible.rowCount) return null;
  const secret = `fa_nfc_${randomBytes(32).toString('base64url')}`;
  const inserted = await client.query(`INSERT INTO club_access_credentials
    (tenant_id,subscription_id,kind,credential_hash) VALUES ($1,$2,'nfc_basic',$3)
    RETURNING id,created_at`, [tenantId,subscriptionId,digest(secret)]);
  await client.query(`INSERT INTO club_audit_log(tenant_id,actor_id,action,target_type,target_id,details)
    VALUES ($1,$2,'club.nfc.issued','club_access_credential',$3,$4::jsonb)`,
    [tenantId,actorId,inserted.rows[0].id,JSON.stringify({subscriptionId,kind:'nfc_basic'})]);
  return {credentialId: inserted.rows[0].id, secret, createdAt: inserted.rows[0].created_at};
}

export async function revokeBasicNfc(client: PoolClient, tenantId: string, credentialId: string, actorId: string) {
  const result = await client.query(`UPDATE club_access_credentials SET revoked_at=NOW()
    WHERE tenant_id=$1 AND id=$2 AND kind='nfc_basic' AND revoked_at IS NULL RETURNING id`, [tenantId,credentialId]);
  if (!result.rowCount) return false;
  await client.query(`INSERT INTO club_audit_log(tenant_id,actor_id,action,target_type,target_id)
    VALUES ($1,$2,'club.nfc.revoked','club_access_credential',$3)`,[tenantId,actorId,credentialId]);
  return true;
}

export async function redeemBasicNfc(client: PoolClient, tenantId: string, secret: string, actorId: string) {
  if (!validNfcSecret(secret)) return null;
  const found = await client.query(`SELECT c.id,c.subscription_id FROM club_access_credentials c
    JOIN club_subscriptions s ON s.tenant_id=c.tenant_id AND s.id=c.subscription_id
    LEFT JOIN club_access_settings a ON a.tenant_id=c.tenant_id
    WHERE c.tenant_id=$1 AND c.credential_hash=$2 AND c.kind='nfc_basic' AND c.revoked_at IS NULL
      AND s.status IN ('active','cancel_at_period_end') AND s.period_start<=NOW() AND s.period_end>NOW()
      AND COALESCE(a.nfc_enabled,true)=true FOR UPDATE OF c`, [tenantId,digest(secret)]);
  if (!found.rowCount) return null;
  const credential = found.rows[0];
  const inserted = await client.query(`INSERT INTO club_checkins(tenant_id,subscription_id,credential_id,method,status,actor_id)
    VALUES ($1,$2,$3,'nfc','accepted',$4) RETURNING id,created_at`,
    [tenantId,credential.subscription_id,credential.id,actorId]);
  return {checkinId:inserted.rows[0].id,subscriptionId:credential.subscription_id,credentialId:credential.id,checkedInAt:inserted.rows[0].created_at};
}
