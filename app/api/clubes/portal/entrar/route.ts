import { NextRequest, NextResponse } from 'next/server';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { CLUB_PORTAL_COOKIE,clubPortalCookieOptions,hashClubPortalToken,newClubPortalToken,validClubPortalToken } from '@/lib/club-portal';
import { CLUB_CUSTOMER_COOKIE,clubCustomerCookieOptions } from '@/lib/club-customer-account';
export async function POST(req:NextRequest) {
 if(!pool) return securityHeaders(NextResponse.json({error:'Serviço indisponível'},{status:503}));
 const body=await req.json().catch(()=>null), token=body?.token;
 if(!validClubPortalToken(token)) return securityHeaders(NextResponse.json({error:'Link inválido'},{status:400}));
 const client=await pool.connect();
 try {
  await client.query('BEGIN');
  const {rows}=await client.query(`UPDATE club_portal_login_tokens SET used_at=NOW()
    WHERE token_hash=$1 AND used_at IS NULL AND expires_at>NOW()
    RETURNING tenant_id,customer_id`,[hashClubPortalToken(token)]);
  if(!rows[0]) { await client.query('ROLLBACK'); return securityHeaders(NextResponse.json({error:'Link expirado ou já utilizado'},{status:401})); }
  const session=newClubPortalToken();
  await client.query(`INSERT INTO club_portal_sessions(tenant_id,customer_id,token_hash,expires_at)
    VALUES($1,$2,$3,NOW()+INTERVAL '7 days')`,[rows[0].tenant_id,rows[0].customer_id,hashClubPortalToken(session)]);
  await client.query('COMMIT');
  const response=securityHeaders(NextResponse.json({success:true}));
  response.cookies.set(CLUB_PORTAL_COOKIE,session,clubPortalCookieOptions);
  response.cookies.set(CLUB_CUSTOMER_COOKIE,'',{...clubCustomerCookieOptions,maxAge:0});
  return response;
 } catch { await client.query('ROLLBACK').catch(()=>{}); return securityHeaders(NextResponse.json({error:'Não foi possível autenticar'},{status:500})); }
 finally {client.release();}
}
