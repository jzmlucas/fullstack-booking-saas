import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { ClubPlanSchema,clubLimit } from "@/lib/club-plans";
import { enforceRateLimit,rateLimitResponse,rateLimitDimensions,RATE_LIMITS } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";
const respond=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status}));
export async function GET(req:NextRequest){
 const auth=await requireAuth(req,["owner","reception","staff"]);if("errorResponse" in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelRead,rateLimitDimensions(req,{type:"user",value:auth.user.id},{type:"tenant",value:auth.user.tenantId}));if(!rate.allowed)return rateLimitResponse(rate);
 if(!pool)return respond({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},503);
 try {const result=await pool.query('SELECT id,name,slug,category,description,price_cents,cycle_months,status,max_members,branding,policies,created_at FROM club_plans WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 100',[auth.user.tenantId]);return respond({clubs:result.rows,canLinkPortalAccount:['owner','reception'].includes(auth.user.role)});}
 catch{return respond({error:"Não foi possível listar os clubes"},500)}
}
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,["owner"]);if("errorResponse" in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:"user",value:auth.user.id},{type:"tenant",value:auth.user.tenantId}));if(!rate.allowed)return rateLimitResponse(rate);
 if(!pool)return respond({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},503);
 let input:unknown;try{input=await req.json()}catch{return respond({error:"Não foi possível ler os dados enviados. Atualize a página e tente novamente."},400)}
 const parsed=ClubPlanSchema.safeParse(input);if(!parsed.success)return respond({error:"Dados inválidos",details:parsed.error.flatten()},400);
 const client=await pool.connect();try{
 await client.query('BEGIN');
 const tenant=await client.query('SELECT plan FROM tenants WHERE id=$1 FOR UPDATE',[auth.user.tenantId]);
 if(!tenant.rowCount){await client.query('ROLLBACK');return respond({error:"Estabelecimento não encontrado"},404)}
 const limit=clubLimit(tenant.rows[0].plan);if(!limit){await client.query('ROLLBACK');return respond({error:"Seu plano não permite criar clubes"},403)}
 const count=await client.query("SELECT count(*)::int AS total FROM club_plans WHERE tenant_id=$1 AND status <> 'archived'",[auth.user.tenantId]);
 if(count.rows[0].total>=limit){await client.query('ROLLBACK');return respond({error:`Limite de ${limit} clubes atingido`},409)}
 const p=parsed.data;const result=await client.query(`INSERT INTO club_plans(tenant_id,name,slug,category,description,price_cents,cycle_months,max_members,branding,policies) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,[auth.user.tenantId,p.name,p.slug,p.category,p.description??null,p.price_cents,p.cycle_months,p.max_members??null,JSON.stringify(p.branding),JSON.stringify(p.policies)]);
 await client.query('INSERT INTO club_plan_versions(tenant_id,plan_id,version,terms) VALUES($1,$2,1,$3)',[auth.user.tenantId,result.rows[0].id,JSON.stringify(p)]);
 await client.query('COMMIT');return respond({club:result.rows[0]},201);
 }catch(e:any){await client.query('ROLLBACK').catch(()=>undefined);console.error("[club-create] Falha ao criar clube",{tenantId:auth.user.tenantId,code:e?.code,constraint:e?.constraint});return respond({error:e?.code==='23505'?"Identificador já utilizado":"Falha ao criar clube"},e?.code==='23505'?409:500)}finally{client.release()}
}
