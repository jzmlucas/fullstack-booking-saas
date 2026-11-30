import { NextRequest,NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { securityHeaders } from "@/lib/security";
const reply=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status}));
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,["owner"]);if("errorResponse" in auth)return auth.errorResponse;
 const body=z.object({credentialId:z.string().uuid()}).strict().safeParse(await req.json().catch(()=>null));if(!body.success)return reply({error:"Dados inválidos"},400);
 if(!pool)return reply({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},503);
 const client=await pool.connect();try{await client.query("BEGIN");
 const r=await client.query(`UPDATE club_access_credentials SET revoked_at=now() WHERE tenant_id=$1 AND id=$2 AND revoked_at IS NULL RETURNING id`,[auth.user.tenantId,body.data.credentialId]);
 if(!r.rowCount){await client.query("ROLLBACK");return reply({error:"Credencial não encontrada ou revogada"},404)}
 await client.query(`INSERT INTO club_audit_log(tenant_id,actor_id,action,target_type,target_id) VALUES($1,$2,'credential_revoked','club_access_credential',$3)`,[auth.user.tenantId,auth.user.id,body.data.credentialId]);
 await client.query("COMMIT");return reply({revoked:true});
 }catch{await client.query("ROLLBACK").catch(()=>{});return reply({error:"Falha ao revogar"},500)}finally{client.release()}
}
