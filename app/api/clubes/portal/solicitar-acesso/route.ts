import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { pool } from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { clientIpFrom, securityHeaders } from '@/lib/security';
import { consumeAuthRateLimit } from '@/lib/auth-rate-limit';
import { newClubPortalToken, hashClubPortalToken } from '@/lib/club-portal';

const Schema=z.object({slug:z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),planSlug:z.string().regex(/^[a-z0-9-]{1,100}$/).optional().or(z.literal('')),email:z.string().email().max(255)}).strict();
const generic={success:true,message:'Se este e-mail estiver cadastrado, você receberá um link de acesso em alguns minutos.'};
export async function POST(req:NextRequest) {
  if (!pool) return securityHeaders(NextResponse.json({error:'Serviço indisponível'},{status:503}));
  const body=await req.json().catch(()=>null);
  const parsed=Schema.safeParse(body);
  if(!parsed.success) return securityHeaders(NextResponse.json({error:'Dados inválidos'},{status:400}));
  const {slug}=parsed.data, email=parsed.data.email.trim().toLowerCase();
  const limit=await consumeAuthRateLimit([`club-portal-ip:${clientIpFrom(req)}`,`club-portal-email:${hashClubPortalToken(email)}`],3);
  if(!limit.ok) return securityHeaders(NextResponse.json({error:'Aguarde antes de solicitar outro link'},{status:429}));
  try {
    const {rows}=await pool.query(`SELECT c.id,c.tenant_id,c.name,c.email FROM customers c
      JOIN tenants t ON t.id=c.tenant_id WHERE t.slug=$1 AND LOWER(c.email)=$2
      ORDER BY c.created_at DESC LIMIT 1`,[slug,email]);
    if(rows[0]) {
      const c=rows[0], token=newClubPortalToken();
      await pool.query(`INSERT INTO club_portal_login_tokens(tenant_id,customer_id,token_hash,expires_at)
        VALUES($1,$2,$3,NOW()+INTERVAL '15 minutes')`,[c.tenant_id,c.id,hashClubPortalToken(token)]);
      const origin=(process.env.NODE_ENV==='production'?process.env.NEXT_PUBLIC_APP_URL||'http://localhost:3000':req.nextUrl.origin||process.env.NEXT_PUBLIC_APP_URL||'http://localhost:3000').replace(/\/$/,'');
      const url=`${origin}/${encodeURIComponent(slug)}/clubes?token=${encodeURIComponent(token)}${parsed.data.planSlug ? `&plano=${encodeURIComponent(parsed.data.planSlug)}` : ''}`;
      await sendEmail({to:c.email,subject:'Seu acesso aos clubes FolhaAgenda',html:`<p>Olá! Para entrar no portal do clube, utilize este link de uso único (válido por 15 minutos):</p><p><a href="${url}">Acessar meus clubes</a></p><p>Se não solicitou, ignore este e-mail.</p>`});
    }
  } catch(error) { console.error('[club-portal-request]',error); }
  return securityHeaders(NextResponse.json(generic));
}
