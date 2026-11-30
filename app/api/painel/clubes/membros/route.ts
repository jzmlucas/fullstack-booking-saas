import { NextRequest,NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit,rateLimitResponse,rateLimitDimensions,RATE_LIMITS } from '@/lib/rate-limit';
import { ClubFamilyError,listClubMembers,addClubDependent,updateClubDependent,removeClubDependent } from '@/lib/club-family';

const uuid=z.string().uuid();
const mutation=z.discriminatedUnion('action',[
 z.object({action:z.literal('add'),subscriptionId:uuid,customerId:uuid,benefitsEnabled:z.boolean().default(false)}).strict(),
 z.object({action:z.literal('update'),subscriptionId:uuid,memberId:uuid,benefitsEnabled:z.boolean()}).strict(),
 z.object({action:z.literal('remove'),subscriptionId:uuid,memberId:uuid}).strict(),
]);
const respond=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}}));
async function authorize(req:NextRequest,write:boolean){
 const auth=await requireAuth(req,write?['owner']:['owner','reception','staff']);
 if('errorResponse' in auth)return {error:auth.errorResponse} as const;
 const rate=await enforceRateLimit(req,write?RATE_LIMITS.panelCreate:RATE_LIMITS.panelRead,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
 if(!rate.allowed)return {error:rateLimitResponse(rate)} as const;
 return {user:auth.user} as const;
}
async function run<T>(tenantId:string,fn:(db:import('pg').PoolClient)=>Promise<T>){
 if(!pool)return respond({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
 const db=await pool.connect();
 try {await db.query('BEGIN');const result=await fn(db);await db.query('COMMIT');return respond(result);}
 catch(e){await db.query('ROLLBACK');if(e instanceof ClubFamilyError)return respond({error:e.message},e.status);
  if((e as {code?:string}).code==='23505')return respond({error:'Este cliente já pertence à assinatura'},409);
  return respond({error:'Não foi possível processar os membros'},500);
 }finally{db.release();}
}
export async function GET(req:NextRequest){
 const auth=await authorize(req,false);if('error' in auth)return auth.error;
 const parsed=uuid.safeParse(req.nextUrl.searchParams.get('subscriptionId'));
 if(!parsed.success)return respond({error:'Selecione uma assinatura para ver as pessoas vinculadas.'},400);
 return run(auth.user.tenantId,db=>listClubMembers(db,auth.user.tenantId,parsed.data));
}
export async function POST(req:NextRequest){
 const auth=await authorize(req,true);if('error' in auth)return auth.error;
 const parsed=mutation.safeParse(await req.json().catch(()=>null));
 if(!parsed.success)return respond({error:'Dados inválidos',details:parsed.error.flatten()},400);
 const p=parsed.data;
 return run(auth.user.tenantId,async db=>{
  if(p.action==='add')return {member:await addClubDependent(db,auth.user.tenantId,p.subscriptionId,p.customerId,p.benefitsEnabled)};
  if(p.action==='update')return {member:await updateClubDependent(db,auth.user.tenantId,p.subscriptionId,p.memberId,p.benefitsEnabled)};
  return {removed:await removeClubDependent(db,auth.user.tenantId,p.subscriptionId,p.memberId)};
 });
}
