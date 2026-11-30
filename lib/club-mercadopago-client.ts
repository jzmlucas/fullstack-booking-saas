/** Tenant-owned Mercado Pago credentials; never use FolhaAgenda SaaS billing keys. */
import type {Pool} from 'pg';
import {decryptMerchantSecret,encryptMerchantSecret} from './club-merchant-asaas';

type MpAccount={encrypted_access_token:string;encrypted_refresh_token:string;access_token_expires_at:Date;mp_user_id:string};
export async function merchantMpAccessToken(db:Pool,tenantId:string):Promise<string>{
 const result=await db.query<MpAccount>(`SELECT encrypted_access_token,encrypted_refresh_token,access_token_expires_at,mp_user_id FROM club_merchant_mercadopago_accounts WHERE tenant_id=$1 AND enabled=true`,[tenantId]);
 if(result.rowCount!==1)throw new Error('Mercado Pago not connected for this tenant');
 const account=result.rows[0];
 if(new Date(account.access_token_expires_at).getTime()>Date.now()+120000)return decryptMerchantSecret(account.encrypted_access_token);
 const clientId=process.env.CLUB_MP_CLIENT_ID,clientSecret=process.env.CLUB_MP_CLIENT_SECRET;
 if(!clientId||!clientSecret)throw new Error('Mercado Pago OAuth configuration missing');
 const response=await fetch('https://api.mercadopago.com/oauth/token',{
  method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.timeout(15000),
  body:JSON.stringify({client_id:clientId,client_secret:clientSecret,grant_type:'refresh_token',refresh_token:decryptMerchantSecret(account.encrypted_refresh_token)})
 });
 if(!response.ok)throw new Error(`Mercado Pago refresh failed (${response.status})`);
 const token=await response.json() as {access_token?:string;refresh_token?:string;expires_in?:number;user_id?:number};
 if(!token.access_token||!token.refresh_token||!token.expires_in||String(token.user_id)!==account.mp_user_id)throw new Error('Invalid refreshed Mercado Pago credentials');
 const encryptedAccess=encryptMerchantSecret(token.access_token),encryptedRefresh=encryptMerchantSecret(token.refresh_token);
 const updated=await db.query(`UPDATE club_merchant_mercadopago_accounts SET encrypted_access_token=$3,encrypted_refresh_token=$4,access_token_expires_at=now()+($5::int*interval '1 second'),updated_at=now() WHERE tenant_id=$1 AND encrypted_refresh_token=$2 RETURNING tenant_id`,[tenantId,account.encrypted_refresh_token,encryptedAccess,encryptedRefresh,token.expires_in]);
 if(!updated.rowCount)return merchantMpAccessToken(db,tenantId);
 return token.access_token;
}
export async function merchantMpFetch<T>(db:Pool,tenantId:string,method:'GET'|'POST'|'PUT',path:string,body?:unknown,idempotencyKey?:string):Promise<T>{
 if(!/^\/(preapproval|authorized_payments|v1\/payments)(\/|$)/.test(path)||path.includes('..'))throw new Error('Invalid Mercado Pago path');
 if(method!=='GET' && !idempotencyKey)throw new Error('Mercado Pago write requires an idempotency key');
 if(idempotencyKey && !/^[a-zA-Z0-9:_-]{12,200}$/.test(idempotencyKey))throw new Error('Invalid idempotency key');
 const token=await merchantMpAccessToken(db,tenantId);
 const response=await fetch(`https://api.mercadopago.com${path}`,{method,headers:{Authorization:`Bearer ${token}`,...(idempotencyKey?{'X-Idempotency-Key':idempotencyKey}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw new Error(`Mercado Pago request failed (${response.status})`);
 return response.json() as Promise<T>;
}
