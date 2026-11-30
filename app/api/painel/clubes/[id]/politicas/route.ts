import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitDimensions, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit';
import { ClubPolicySettingsSchema, readClubPolicySettings } from '@/lib/club-policy-settings';

const reply = (data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status}));
type Context={params:Promise<{id:string}>};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(req:NextRequest,{params}:Context){
 const auth=await requireAuth(req,['owner','reception','staff']); if('errorResponse' in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelRead,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));if(!rate.allowed)return rateLimitResponse(rate);
 const {id}=await params;if(!UUID.test(id))return reply({error:'Clube inválido'},400);
 if(!pool)return reply({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
 try{const r=await pool.query('SELECT id,name,status,policies FROM club_plans WHERE id=$1 AND tenant_id=$2',[id,auth.user.tenantId]);if(!r.rowCount)return reply({error:'Clube não encontrado'},404);
 return reply({club:{id:r.rows[0].id,name:r.rows[0].name,status:r.rows[0].status},settings:readClubPolicySettings(r.rows[0].policies)});
 }catch{return reply({error:'Não foi possível consultar as políticas'},500)}
}

export async function PUT(req:NextRequest,{params}:Context){
 const auth=await requireAuth(req,['owner']);if('errorResponse' in auth)return auth.errorResponse;
 const origin=req.headers.get('origin');if(origin&&origin!==req.nextUrl.origin)return reply({error:'Origem não autorizada'},403);
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));if(!rate.allowed)return rateLimitResponse(rate);
 const {id}=await params;if(!UUID.test(id))return reply({error:'Clube inválido'},400);
 if(!pool)return reply({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
 let body:unknown;try{body=await req.json()}catch{return reply({error:'Não foi possível ler os dados enviados. Atualize a página e tente novamente.'},400)}
 const parsed=ClubPolicySettingsSchema.safeParse(body);if(!parsed.success)return reply({error:'Políticas inválidas',details:parsed.error.flatten()},400);
 const client=await pool.connect();try{
  await client.query('BEGIN');
  const r=await client.query('SELECT status,policies FROM club_plans WHERE id=$1 AND tenant_id=$2 FOR UPDATE',[id,auth.user.tenantId]);
  if(!r.rowCount){await client.query('ROLLBACK');return reply({error:'Clube não encontrado'},404)}
  // Published plans have subscribers whose contracted terms must remain immutable.
  if(r.rows[0].status!=='draft'){await client.query('ROLLBACK');return reply({error:'Somente clubes em rascunho podem ter políticas alteradas. Para clubes publicados, crie uma nova versão contratual.'},409)}
  const previous=r.rows[0].policies && typeof r.rows[0].policies==='object' && !Array.isArray(r.rows[0].policies)?r.rows[0].policies:{};
  const merged={...previous,...parsed.data};
  await client.query('UPDATE club_plans SET policies=$3::jsonb WHERE id=$1 AND tenant_id=$2',[id,auth.user.tenantId,JSON.stringify(merged)]);
  await client.query('UPDATE club_plan_versions SET terms=jsonb_set(terms,\'{policies}\',$3::jsonb,true) WHERE tenant_id=$1 AND plan_id=$2 AND version=(SELECT max(version) FROM club_plan_versions WHERE tenant_id=$1 AND plan_id=$2)',[auth.user.tenantId,id,JSON.stringify(merged)]);
  await client.query('COMMIT');return reply({saved:true,settings:parsed.data});
 }catch{await client.query('ROLLBACK');return reply({error:'Não foi possível salvar as políticas'},500)}finally{client.release()}
}
