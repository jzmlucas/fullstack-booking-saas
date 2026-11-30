import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { requireAuth } from '@/lib/auth';
import { pool } from '@/lib/db';
import { promotionLimit, promotionFeatures, promotionColor, promotionStyle } from '@/lib/promotion';
export async function GET(req: NextRequest) {
 const auth=await requireAuth(req,['owner']); if('errorResponse' in auth)return auth.errorResponse;
 if(!pool)return NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503});
 const {rows:t}=await pool.query('SELECT plan,pending_plan,pending_plan_kind,pending_plan_effective_at FROM tenants WHERE id=$1',[auth.user.tenantId]);
 if(!t.length)return NextResponse.json({error:'Estabelecimento não encontrado'},{status:404});
 const plan=t[0].plan;const limit=promotionLimit(plan);
 const {rows}=await pool.query(`SELECT l.*,COALESCE((SELECT sum(s.hits) FROM tenant_promotion_daily_stats s WHERE s.link_id=l.id),0)::int AS accesses, row_number() OVER(ORDER BY l.created_at,l.id)::int AS slot FROM tenant_promotion_links l WHERE l.tenant_id=$1 ORDER BY l.created_at,l.id`,[auth.user.tenantId]);
 return NextResponse.json({links:rows.map(r=>({...r,plan_blocked:limit!==null&&r.slot>limit})),plan,limit,features:promotionFeatures(plan),pendingDowngrade:t[0].pending_plan_kind==='downgrade'?{plan:t[0].pending_plan,effectiveAt:t[0].pending_plan_effective_at,excess:Math.max(0,rows.length-(promotionLimit(t[0].pending_plan)??Infinity))}:null});
}
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,['owner']);if('errorResponse'in auth)return auth.errorResponse;
 if(!pool)return NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503});
 const b=await req.json().catch(()=>null);
 if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.length>120||typeof b.locationName!=='string'||b.locationName.length>160||!['qr','nfc','both'].includes(b.channel))return NextResponse.json({error:'Dados inválidos'},{status:400});
 const client=await pool.connect();try{
 await client.query('BEGIN');
 const {rows:t}=await client.query('SELECT plan FROM tenants WHERE id=$1 FOR UPDATE',[auth.user.tenantId]);if(!t.length){await client.query('ROLLBACK');return NextResponse.json({error:'Estabelecimento não encontrado'},{status:404});}
 const plan=t[0].plan;const limit=promotionLimit(plan);
 const {rows:c}=await client.query('SELECT count(*)::int AS total FROM tenant_promotion_links WHERE tenant_id=$1',[auth.user.tenantId]);
 if(limit!==null&&c[0].total>=limit){await client.query('ROLLBACK');return NextResponse.json({error:`Seu plano permite no máximo ${limit} ponto(s) de divulgação. Exclua um ponto ou faça upgrade.`,code:'PROMOTION_LIMIT'},{status:409});}
 const foreground=promotionFeatures(plan).colors&&promotionColor(b.foreground)?b.foreground:'#000000';
 const background=promotionFeatures(plan).colors&&promotionColor(b.background)?b.background:'#FFFFFF';
 const qrStyle=promotionFeatures(plan).colors&&promotionStyle(b.qrStyle)?b.qrStyle:'square';
 const logoEnabled=promotionFeatures(plan).advanced&&b.logoEnabled===true;
 const {rows}=await client.query(`INSERT INTO tenant_promotion_links(tenant_id,code,name,location_name,channel,foreground,background,qr_style,logo_enabled) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,[auth.user.tenantId,randomBytes(16).toString('base64url'),b.name.trim(),b.locationName.trim(),b.channel,foreground,background,qrStyle,logoEnabled]);
 await client.query('COMMIT');return NextResponse.json({link:rows[0]},{status:201});
 }catch(e){await client.query('ROLLBACK').catch(()=>{});console.error('[promotion create]',e);return NextResponse.json({error:'Falha ao criar ponto'},{status:500});}finally{client.release();}
}
