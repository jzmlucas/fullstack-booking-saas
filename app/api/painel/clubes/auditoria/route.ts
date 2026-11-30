import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { securityHeaders } from '@/lib/security';
import { enforceRateLimit,rateLimitDimensions,rateLimitResponse,RATE_LIMITS } from '@/lib/rate-limit';

// Excel formula injection defense, including leading whitespace and control characters.
function csvCell(value:unknown):string {
 const s=String(value??'');
 const safe=/^[\s\x00-\x1f]*[=+@\-]/.test(s)?`'${s}`:s;
 return `"${safe.replace(/"/g,'""')}"`;
}
export async function GET(req:NextRequest){
 const auth=await requireAuth(req,['owner']);if('errorResponse' in auth)return auth.errorResponse;
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelRead,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
 if(!rate.allowed)return rateLimitResponse(rate);
 if(!pool)return securityHeaders(NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503}));
 const raw=req.nextUrl.searchParams.get('limit');const format=req.nextUrl.searchParams.get('format');
 if((raw!==null&&(!/^\d+$/.test(raw)||Number(raw)<1||Number(raw)>500))||(format!==null&&format!=='csv'))
  return securityHeaders(NextResponse.json({error:'Parâmetros inválidos'},{status:400}));
 try{
  const {rows}=await pool.query(`SELECT id::text,action,target_type,target_id::text,actor_id::text,created_at
   FROM club_audit_log WHERE tenant_id=$1 ORDER BY created_at DESC,id DESC LIMIT $2`,[auth.user.tenantId,raw?Number(raw):100]);
  if(format==='csv'){
   const columns=['id','action','target_type','target_id','actor_id','created_at'] as const;
   const csv='\uFEFF'+[columns.join(';'),...rows.map(r=>columns.map(k=>csvCell(r[k] instanceof Date?r[k].toISOString():r[k])).join(';'))].join('\r\n');
   return securityHeaders(new NextResponse(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="clubes-auditoria.csv"','Cache-Control':'no-store'}}));
  }
  const response=securityHeaders(NextResponse.json({items:rows,limit:raw?Number(raw):100,note:'Amostra dos eventos mais recentes; dados sensíveis em details não são exportados.'}));
  response.headers.set('Cache-Control','no-store');return response;
 }catch{return securityHeaders(NextResponse.json({error:'Não foi possível consultar auditoria'},{status:500}));}
}
