import {NextRequest,NextResponse} from "next/server";import {requireAuth} from "@/lib/auth";import {pool} from "@/lib/db";
export async function GET(request:NextRequest){const a=await requireAuth(request);if("errorResponse"in a)return a.errorResponse;if(!pool)return NextResponse.json({error:"Serviço temporariamente indisponível. Tente novamente em instantes."},{status:503});
const t=(await pool.query(`SELECT whatsapp_status,slug FROM tenants WHERE id=$1`,[a.user.tenantId])).rows[0];
const [s,p,h]=await Promise.all([
 pool.query(`SELECT COUNT(*)::int count FROM services WHERE tenant_id=$1 AND is_active=true`,[a.user.tenantId]),
 pool.query(`SELECT COUNT(*)::int count FROM professionals WHERE tenant_id=$1 AND is_active=true`,[a.user.tenantId]),
 pool.query(`SELECT COUNT(*)::int count FROM tenant_business_hours WHERE tenant_id=$1 AND is_open=true`,[a.user.tenantId])
]);
return NextResponse.json({steps:{whatsapp:t?.whatsapp_status==="CONECTADO",publicPage:Boolean(t?.slug),services:s.rows[0].count>0,professionals:p.rows[0].count>0,hours:h.rows[0].count>0},whatsappStatus:t?.whatsapp_status||"DESCONECTADO",publicUrl:`/${t?.slug}`});}