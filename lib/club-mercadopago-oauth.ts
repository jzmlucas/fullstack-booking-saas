import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { encryptMerchantSecret } from "@/lib/club-merchant-asaas";
import type { Pool } from "pg";
const appId = () => { const v=process.env.CLUB_MP_CLIENT_ID; if(!v) throw new Error("CLUB_MP_CLIENT_ID missing"); return v; };
const secret = () => { const v=process.env.CLUB_MP_CLIENT_SECRET; if(!v) throw new Error("CLUB_MP_CLIENT_SECRET missing"); return v; };
const redirect = () => { const v=process.env.CLUB_MP_REDIRECT_URI; if(!v || !v.startsWith("https://")) throw new Error("HTTPS redirect required"); return v; };
const sign = (value:string) => createHmac("sha256",secret()).update(value).digest("base64url");
export function createMpState(tenantId:string,userId:string,tenantSlug:string) {
 if(!/^[a-z0-9-]{1,100}$/.test(tenantSlug))throw new Error("Invalid establishment slug");
 const value=Buffer.from(JSON.stringify({tenantId,userId,tenantSlug,nonce:randomBytes(24).toString("base64url"),expires:Date.now()+600000})).toString("base64url");
 return `${value}.${sign(value)}`;
}
export function verifyMpState(state:string) {
 const [value,signature,...extra]=state.split("."); if(!value||!signature||extra.length)throw new Error("Invalid state");
 const expected=Buffer.from(sign(value));const actual=Buffer.from(signature);
 if(expected.length!==actual.length||!timingSafeEqual(expected,actual))throw new Error("Invalid state signature");
 const parsed=JSON.parse(Buffer.from(value,"base64url").toString()) as {tenantId:string;userId:string;tenantSlug:string;expires:number};
 if(!parsed.tenantId||!parsed.userId||! /^[a-z0-9-]{1,100}$/.test(parsed.tenantSlug)||!Number.isFinite(parsed.expires)||Date.now()>parsed.expires)throw new Error("Expired state");
 return parsed;
}
export function mpAuthorizationUrl(state:string) {
 const url=new URL("https://auth.mercadopago.com/authorization");
 url.searchParams.set("client_id",appId());url.searchParams.set("response_type","code");url.searchParams.set("platform_id","mp");url.searchParams.set("redirect_uri",redirect());url.searchParams.set("state",state);
 return url.toString();
}
export async function exchangeMpCode(db:Pool,tenantId:string,code:string) {
 const response=await fetch("https://api.mercadopago.com/oauth/token",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({client_id:appId(),client_secret:secret(),grant_type:"authorization_code",code,redirect_uri:redirect()}),cache:"no-store",signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error(`Mercado Pago OAuth failed: ${response.status}`);
 const result=await response.json() as {access_token?:string;refresh_token?:string;user_id?:number;expires_in?:number};
 if(!result.access_token||!result.refresh_token||!result.user_id||!result.expires_in)throw new Error("Incomplete Mercado Pago authorization");
 await db.query(`INSERT INTO club_merchant_mercadopago_accounts(tenant_id,mp_user_id,encrypted_access_token,encrypted_refresh_token,access_token_expires_at,enabled)
 VALUES($1,$2,$3,$4,now()+($5::int*interval '1 second'),true)
 ON CONFLICT(tenant_id) DO UPDATE SET mp_user_id=EXCLUDED.mp_user_id,encrypted_access_token=EXCLUDED.encrypted_access_token,encrypted_refresh_token=EXCLUDED.encrypted_refresh_token,access_token_expires_at=EXCLUDED.access_token_expires_at,enabled=true,updated_at=now()`,
 [tenantId,String(result.user_id),encryptMerchantSecret(result.access_token),encryptMerchantSecret(result.refresh_token),result.expires_in]);
}
