import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { pool } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { redeemClubQr, validQrChallenge } from '@/lib/club-qr-checkin';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from '@/lib/rate-limit';
const respond=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}}));
const schema=z.object({token:z.string()}).strict();
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,['owner','reception','staff']);
 if('errorResponse' in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
 if(!rate.allowed)return rateLimitResponse(rate);
 const parsed=schema.safeParse(await req.json().catch(()=>null));
 if(!parsed.success||!validQrChallenge(parsed.data.token))return respond({error:'Código inválido'},400);
 if(!pool)return respond({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const result=await redeemClubQr(client,auth.user.tenantId,parsed.data.token,auth.user.id);
  if(!result){await client.query('ROLLBACK');return respond({error:'Código expirado, já utilizado ou assinatura inelegível'},409)}
  await client.query('COMMIT');return respond({checkin:result});
 }catch{await client.query('ROLLBACK');return respond({error:'Não foi possível validar o acesso'},500)}finally{client.release()}
}
