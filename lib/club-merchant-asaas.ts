/** Merchant-scoped Asaas HTTP client. This never uses the SaaS Asaas API key. */
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

type Db = Pick<Pool | PoolClient, 'query'>;
type Environment = 'sandbox' | 'production';
const BASE: Record<Environment,string> = {
 sandbox: 'https://api-sandbox.asaas.com/v3',
 production: 'https://api.asaas.com/v3',
};
function encryptionKey(): Buffer {
 const hex = process.env.CLUB_ASAAS_ENCRYPTION_KEY || '';
 if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error('CLUB_ASAAS_ENCRYPTION_KEY must be 32 random bytes encoded as hex');
 return Buffer.from(hex,'hex');
}
export function encryptMerchantSecret(value: string): string {
 if (!value || value.length > 1024) throw new Error('Invalid secret');
 const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv);
 const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 return ['v1',iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
export function decryptMerchantSecret(value: string): string {
 const parts=value.split('.');if(parts.length!==4 || parts[0]!=='v1')throw new Error('Unsupported secret format');
 const iv=Buffer.from(parts[1],'base64url');const tag=Buffer.from(parts[2],'base64url');
 if(iv.length!==12 || tag.length!==16)throw new Error('Invalid secret envelope');
 const decipher=createDecipheriv('aes-256-gcm',encryptionKey(),iv);decipher.setAuthTag(tag);
 return Buffer.concat([decipher.update(Buffer.from(parts[3],'base64url')),decipher.final()]).toString('utf8');
}
export const secretHash=(secret:string)=>createHash('sha256').update(secret).digest('hex');
export function safeSecretEqual(a:string,b:string):boolean {
 const aa=Buffer.from(secretHash(a),'hex');const bb=Buffer.from(secretHash(b),'hex');
 return timingSafeEqual(aa,bb);
}
export async function saveMerchantAsaasAccount(db:Db,args:{tenantId:string;apiKey:string;webhookToken:string;environment:Environment}) {
 const {tenantId,apiKey,webhookToken,environment}=args;
 if(!/^[0-9a-f-]{36}$/i.test(tenantId))throw new Error('Invalid tenant id');
 if(!['sandbox','production'].includes(environment))throw new Error('Invalid environment');
 const expected=environment==='sandbox'?'$aact_hmlg_':'$aact_prod_';
 if(!apiKey.startsWith(expected))throw new Error('Asaas API key environment mismatch');
 if(webhookToken.length<32)throw new Error('Webhook token must be at least 32 characters');
 await db.query(`INSERT INTO club_merchant_payment_accounts(tenant_id,environment,encrypted_api_key,api_key_fingerprint,webhook_token_hash,enabled,verified_at)
 VALUES($1,$2,$3,$4,$5,false,NULL)
 ON CONFLICT(tenant_id) DO UPDATE SET environment=EXCLUDED.environment,encrypted_api_key=EXCLUDED.encrypted_api_key,
 api_key_fingerprint=EXCLUDED.api_key_fingerprint,webhook_token_hash=EXCLUDED.webhook_token_hash,
 enabled=false,verified_at=NULL,updated_at=now()`,
 [tenantId,environment,encryptMerchantSecret(apiKey),secretHash(apiKey),secretHash(webhookToken)]);
}
export async function findMerchantByWebhookToken(db:Db, token:string):Promise<string|null> {
 if(!token || token.length<32)return null;
 const result=await db.query('SELECT tenant_id FROM club_merchant_payment_accounts WHERE webhook_token_hash=$1 AND enabled=true',[secretHash(token)]);
 return result.rows.length===1?result.rows[0].tenant_id:null;
}
export async function merchantAsaasFetch<T>(db:Db,tenantId:string,method:'GET'|'POST'|'PUT'|'DELETE',path:string,body?:unknown,idempotencyKey?:string):Promise<T> {
 if(!/^\/[a-zA-Z0-9/?=&_.%-]+$/.test(path)||path.startsWith('//'))throw new Error('Invalid Asaas API path');
 const result=await db.query('SELECT environment,encrypted_api_key FROM club_merchant_payment_accounts WHERE tenant_id=$1 AND enabled=true AND verified_at IS NOT NULL',[tenantId]);
 if(result.rows.length!==1)throw new Error('Merchant Asaas account is not enabled and verified');
 const account=result.rows[0] as {environment:Environment;encrypted_api_key:string};
 const key=decryptMerchantSecret(account.encrypted_api_key);
 const response=await fetch(BASE[account.environment]+path,{method,headers:{'Content-Type':'application/json',Accept:'application/json',access_token:key,'User-Agent':'FolhaAgenda/1.0',...(idempotencyKey?{'Idempotency-Key':secretHash(idempotencyKey).slice(0,48)}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000),cache:'no-store'});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(`Merchant Asaas request failed (HTTP ${response.status})`);
 return payload as T;
}
