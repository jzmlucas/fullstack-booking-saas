import { NextRequest,NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { pool } from "@/lib/db";
import { ClubPlanUpdateSchema } from "@/lib/club-plans";
import { securityHeaders } from "@/lib/security";
import { enforceRateLimit,rateLimitResponse,rateLimitDimensions,RATE_LIMITS } from "@/lib/rate-limit";
const reply=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status}));
const validId=(id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
export async function PATCH(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 const auth=await requireAuth(req,['owner']);if('errorResponse' in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));if(!rate.allowed)return rateLimitResponse(rate);
 const {id}=await params;if(!validId(id))return reply({error:'Clube não encontrado. Atualize a página e tente novamente.'},400);if(!pool)return reply({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
 let body:unknown;try{body=await req.json()}catch{return reply({error:'Não foi possível ler os dados enviados. Atualize a página e tente novamente.'},400)}
 const parsed=ClubPlanUpdateSchema.safeParse(body);if(!parsed.success||!Object.keys(parsed.data??{}).length)return reply({error:'Dados inválidos'},400);
 const client=await pool.connect();try{await client.query('BEGIN');
 const current=await client.query('SELECT * FROM club_plans WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[auth.user.tenantId,id]);if(!current.rowCount){await client.query('ROLLBACK');return reply({error:'Clube não encontrado'},404)}
 const old=current.rows[0];if(old.status==='archived'){await client.query('ROLLBACK');return reply({error:'Clube arquivado'},409)}
 const merged={...old,...parsed.data,branding:parsed.data.branding??old.branding,policies:parsed.data.policies??old.policies};
 const r=await client.query(`UPDATE club_plans SET name=$3,slug=$4,description=$5,price_cents=$6,cycle_months=$7,max_members=$8,branding=$9,policies=$10,status=$11,category=$12,updated_at=now() WHERE tenant_id=$1 AND id=$2 RETURNING *`,[auth.user.tenantId,id,merged.name,merged.slug,merged.description,merged.price_cents,merged.cycle_months,merged.max_members,JSON.stringify(merged.branding),JSON.stringify(merged.policies),merged.status,merged.category]);
 const version=await client.query('SELECT coalesce(max(version),0)+1 AS next FROM club_plan_versions WHERE tenant_id=$1 AND plan_id=$2',[auth.user.tenantId,id]);
 await client.query('INSERT INTO club_plan_versions(tenant_id,plan_id,version,terms) VALUES($1,$2,$3,$4)',[auth.user.tenantId,id,version.rows[0].next,JSON.stringify(merged)]);
 await client.query('COMMIT');return reply({club:r.rows[0]});
 }catch(e:any){await client.query('ROLLBACK');return reply({error:e?.code==='23505'?'Este endereço já está em uso. Escolha outro.':'Não foi possível salvar o clube agora. Tente novamente.'},e?.code==='23505'?409:500)}finally{client.release()}
}
