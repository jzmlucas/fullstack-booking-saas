import { NextRequest,NextResponse } from 'next/server';
import { z } from 'zod';
import { pool } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit,rateLimitResponse,rateLimitDimensions,RATE_LIMITS } from '@/lib/rate-limit';
import { issueBasicNfc,revokeBasicNfc,redeemBasicNfc,validNfcSecret } from '@/lib/club-nfc';
const uuid=z.string().uuid();
const schema=z.discriminatedUnion('action',[
 z.object({action:z.literal('issue'),subscriptionId:uuid}).strict(),
 z.object({action:z.literal('revoke'),credentialId:uuid}).strict(),
 z.object({action:z.literal('checkin'),secret:z.string().max(100)}).strict(),
]);
const respond=(data:unknown,status=200)=>securityHeaders(NextResponse.json(data,{status,headers:{'Cache-Control':'no-store','Pragma':'no-cache'}}));
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,['owner','reception','staff']);
 if('errorResponse' in auth)return auth.errorResponse;
 const limit=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
 if(!limit.allowed)return rateLimitResponse(limit);
 const parsed=schema.safeParse(await req.json().catch(()=>null));
 if(!parsed.success)return respond({error:'Dados inválidos'},400);
 const input=parsed.data;
 if(input.action!=='checkin' && auth.user.role!=='owner')return respond({error:'Somente o proprietário pode gerenciar credenciais'},403);
 if(input.action==='checkin'&&!validNfcSecret(input.secret))return respond({error:'Credencial inválida'},400);
 if(!pool)return respond({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const result=input.action==='issue'
    ?await issueBasicNfc(client,auth.user.tenantId,input.subscriptionId,auth.user.id)
    :input.action==='revoke'
      ?await revokeBasicNfc(client,auth.user.tenantId,input.credentialId,auth.user.id)
      :await redeemBasicNfc(client,auth.user.tenantId,input.secret,auth.user.id);
  if(!result){await client.query('ROLLBACK');return respond({error:'Credencial não encontrada, revogada ou assinatura inelegível'},409)}
  await client.query('COMMIT');
  return respond(input.action==='issue'?{credential:result,warning:'O segredo é exibido uma única vez. Grave-o no cartão com segurança.'}:input.action==='revoke'?{revoked:true}:{checkin:result});
 }catch{await client.query('ROLLBACK');return respond({error:'Falha ao processar credencial NFC'},500)}finally{client.release()}
}
