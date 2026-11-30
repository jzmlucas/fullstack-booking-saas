import { NextRequest,NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';import { pool } from '@/lib/db';import { promotionFeatures,promotionColor,promotionStyle } from '@/lib/promotion';
const validId=(id:string)=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
export async function PATCH(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 const auth=await requireAuth(req,['owner']);if('errorResponse'in auth)return auth.errorResponse;
 if(!pool)return NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503});const {id}=await params;if(!validId(id))return NextResponse.json({error:'Link não encontrado. Atualize a página e tente novamente.'},{status:400});
 const b=await req.json().catch(()=>null);if(!b||typeof b.name!=='string'||!b.name.trim()||b.name.length>120||typeof b.locationName!=='string'||b.locationName.length>160||typeof b.isActive!=='boolean'||!['qr','nfc','both'].includes(b.channel))return NextResponse.json({error:'Dados inválidos'},{status:400});
 const {rows:t}=await pool.query('SELECT plan FROM tenants WHERE id=$1',[auth.user.tenantId]);if(!t.length)return NextResponse.json({error:'Estabelecimento não encontrado'},{status:404});
 const f=promotionFeatures(t[0].plan);
 if(f.colors&&(!promotionColor(b.foreground)||!promotionColor(b.background)||!promotionStyle(b.qrStyle)))return NextResponse.json({error:'Personalização inválida'},{status:400});
 const {rows}=await pool.query(`UPDATE tenant_promotion_links SET name=$3,location_name=$4,channel=$5,is_active=$6,foreground=$7,background=$8,qr_style=$9,logo_enabled=$10,updated_at=now() WHERE id=$1 AND tenant_id=$2 RETURNING *`,[id,auth.user.tenantId,b.name.trim(),b.locationName.trim(),b.channel,b.isActive,f.colors?b.foreground:'#000000',f.colors?b.background:'#FFFFFF',f.colors?b.qrStyle:'square',f.advanced&&b.logoEnabled===true]);
 return rows.length?NextResponse.json({link:rows[0]}):NextResponse.json({error:'Não encontrado'},{status:404});
}
export async function DELETE(req:NextRequest,{params}:{params:Promise<{id:string}>}){
 const auth=await requireAuth(req,['owner']);if('errorResponse'in auth)return auth.errorResponse;if(!pool)return NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503});
 const {id}=await params;if(!validId(id))return NextResponse.json({error:'Link não encontrado. Atualize a página e tente novamente.'},{status:400});
 const {rowCount}=await pool.query('DELETE FROM tenant_promotion_links WHERE id=$1 AND tenant_id=$2',[id,auth.user.tenantId]);
 return rowCount?NextResponse.json({ok:true}):NextResponse.json({error:'Não encontrado'},{status:404});
}
