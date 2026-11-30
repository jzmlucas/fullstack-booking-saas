import { NextRequest,NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { clubTokenHash,isClubToken } from "@/lib/club-access";
import { securityHeaders } from "@/lib/security";
import { enforceRateLimit,rateLimitResponse,rateLimitDimensions,RATE_LIMITS } from "@/lib/rate-limit";
const reply=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status}));
const schema=z.object({token:z.string().refine(isClubToken),method:z.enum(["qr","nfc","printed"])}).strict();
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,["owner","reception","staff"]);if("errorResponse" in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:"user",value:auth.user.id},{type:"tenant",value:auth.user.tenantId}));if(!rate.allowed)return rateLimitResponse(rate);
 const parsed=schema.safeParse(await req.json().catch(()=>null));if(!parsed.success)return reply({error:"Credencial inválida"},400);
 if(!pool)return reply({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},503);
 const tenantId=auth.user.tenantId,{token,method}=parsed.data,hash=clubTokenHash(token);
 const client=await pool.connect();try{await client.query("BEGIN");
 let subscriptionId:string,credentialId:string|null=null;
 if(method==="qr"){
  const r=await client.query(`UPDATE club_access_challenges SET used_at=now() WHERE tenant_id=$1 AND token_hash=$2 AND used_at IS NULL AND expires_at>now() RETURNING subscription_id`,[tenantId,hash]);
  if(!r.rowCount){await client.query("ROLLBACK");return reply({valid:false,reason:"Credencial expirada ou utilizada"},403)}subscriptionId=r.rows[0].subscription_id;
 }else{
  const kind=method==="nfc"?"nfc_basic":"printed";
  const r=await client.query(`SELECT id,subscription_id FROM club_access_credentials WHERE tenant_id=$1 AND credential_hash=$2 AND kind=$3 AND revoked_at IS NULL FOR UPDATE`,[tenantId,hash,kind]);
  if(!r.rowCount){await client.query("ROLLBACK");return reply({valid:false,reason:"Credencial desconhecida ou revogada"},403)}subscriptionId=r.rows[0].subscription_id;credentialId=r.rows[0].id;
 }
 const sub=await client.query(`SELECT s.id,s.status,s.period_end,s.customer_id,p.name AS club_name,c.name AS customer_name FROM club_subscriptions s JOIN club_plans p ON p.id=s.plan_id AND p.tenant_id=s.tenant_id JOIN customers c ON c.id=s.customer_id AND c.tenant_id=s.tenant_id WHERE s.tenant_id=$1 AND s.id=$2 FOR UPDATE OF s`,[tenantId,subscriptionId]);
 const s=sub.rows[0];const valid=!!s&&["active","cancel_at_period_end"].includes(s.status)&&s.period_end&&new Date(s.period_end)>new Date();
 await client.query(`INSERT INTO club_checkins(tenant_id,subscription_id,credential_id,method,status,actor_id) VALUES($1,$2,$3,$4,$5,$6)`,[tenantId,subscriptionId,credentialId,method,valid?"accepted":"denied",auth.user.id]);
 await client.query("COMMIT");return reply({valid:Boolean(valid),club:s?.club_name??null,customer:s?.customer_name??null,subscriptionId:valid?subscriptionId:null},valid?200:403);
 }catch{await client.query("ROLLBACK").catch(()=>{});return reply({error:"Erro ao validar credencial"},500)}finally{client.release()}
}
