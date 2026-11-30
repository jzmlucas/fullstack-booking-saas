import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { clubToken, clubTokenHash } from "@/lib/club-access";
import { securityHeaders } from "@/lib/security";
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from "@/lib/rate-limit";
const schema=z.object({subscriptionId:z.string().uuid(),kind:z.enum(["qr","nfc_basic","printed"])}).strict();
const reply=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status}));
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,["owner","reception"]);if("errorResponse" in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:"user",value:auth.user.id},{type:"tenant",value:auth.user.tenantId}));if(!rate.allowed)return rateLimitResponse(rate);
 const parsed=schema.safeParse(await req.json().catch(()=>null));if(!parsed.success)return reply({error:"Dados inválidos"},400);
 if(!pool)return reply({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},503);
 const {subscriptionId,kind}=parsed.data;const tenantId=auth.user.tenantId;
 const client=await pool.connect();try{
  await client.query("BEGIN");
  const check=await client.query(`SELECT s.id,s.status,s.period_end,coalesce(a.qr_enabled,true) qr_enabled,coalesce(a.nfc_enabled,true) nfc_enabled FROM club_subscriptions s LEFT JOIN club_access_settings a ON a.tenant_id=s.tenant_id WHERE s.tenant_id=$1 AND s.id=$2 FOR UPDATE OF s`,[tenantId,subscriptionId]);
  if(!check.rowCount){await client.query("ROLLBACK");return reply({error:"Assinatura não encontrada"},404)}
  const s=check.rows[0];if(!["active","cancel_at_period_end"].includes(s.status)||!s.period_end||new Date(s.period_end)<=new Date()){await client.query("ROLLBACK");return reply({error:"Assinatura sem acesso vigente"},409)}
  if((kind==="qr"&&!s.qr_enabled)||(kind==="nfc_basic"&&!s.nfc_enabled)){await client.query("ROLLBACK");return reply({error:"Identificação desabilitada"},403)}
  const token=clubToken(),hash=clubTokenHash(token);
  if(kind==="qr"){
   const ttl=await client.query("SELECT coalesce((SELECT qr_ttl_seconds FROM club_access_settings WHERE tenant_id=$1),60) AS seconds",[tenantId]);
   await client.query("INSERT INTO club_access_challenges(tenant_id,subscription_id,token_hash,expires_at) VALUES($1,$2,$3,now()+($4::int * interval '1 second'))",[tenantId,subscriptionId,hash,ttl.rows[0].seconds]);
   await client.query("COMMIT");return reply({token,kind,expiresInSeconds:ttl.rows[0].seconds},201);
  }
  const inserted=await client.query("INSERT INTO club_access_credentials(tenant_id,subscription_id,kind,credential_hash) VALUES($1,$2,$3,$4) RETURNING id",[tenantId,subscriptionId,kind,hash]);
  await client.query("INSERT INTO club_audit_log(tenant_id,actor_id,action,target_type,target_id) VALUES($1,$2,'credential_issued','club_access_credential',$3)",[tenantId,auth.user.id,inserted.rows[0].id]);
  await client.query("COMMIT");return reply({credentialId:inserted.rows[0].id,token,kind},201);
 }catch{await client.query("ROLLBACK").catch(()=>{});return reply({error:"Falha ao emitir credencial"},500)}finally{client.release()}
}
