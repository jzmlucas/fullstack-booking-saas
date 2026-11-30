import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import QRCode from 'qrcode';
import { pool } from '@/lib/db';
import { clubPortalIdentity } from '@/lib/club-portal';
import { issueClubQr } from '@/lib/club-qr-checkin';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit, rateLimitResponse, rateLimitDimensions, RATE_LIMITS } from '@/lib/rate-limit';

const respond = (data: unknown, status=200) => securityHeaders(NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}}));
const schema=z.object({subscriptionId:z.string().uuid()}).strict();
export async function POST(req: NextRequest) {
  if(!pool)return respond({error:'Serviço indisponível'},503);
  const input=schema.safeParse(await req.json().catch(()=>null));
  if(!input.success)return respond({error:'Dados inválidos'},400);
  const tenant=await pool.query('SELECT tenant_id FROM club_subscriptions WHERE id=$1',[input.data.subscriptionId]);
  if(!tenant.rows[0])return respond({error:'Assinatura não encontrada'},404);
  const identity=await clubPortalIdentity(req,tenant.rows[0].tenant_id);
  if(!identity)return respond({error:'Sessão inválida'},401);
  const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:'tenant',value:identity.tenantId},{type:'user',value:identity.customerId}));
  if(!rate.allowed)return rateLimitResponse(rate);
  try {
    const challenge=await issueClubQr(pool,identity.tenantId,identity.customerId,input.data.subscriptionId);
    if(!challenge)return respond({error:'Carteirinha indisponível para esta assinatura'},403);
    const qr=await QRCode.toDataURL(challenge.token,{errorCorrectionLevel:'M',margin:2,width:280});
    return respond({qr,expiresInSeconds:challenge.expiresInSeconds});
  }catch{return respond({error:'Não foi possível gerar a carteirinha'},500)}
}
