import {NextRequest,NextResponse} from 'next/server';
import {requireAuth} from '@/lib/auth';
import {pool} from '@/lib/db';
import {z} from 'zod';
const schema=z.object({provider:z.enum(['asaas','mercadopago'])}).strict();
export async function GET(req:NextRequest){
 const auth=await requireAuth(req,['owner']);if('errorResponse' in auth)return auth.errorResponse;
 if(!pool)return NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503});
 const r=await pool.query(`SELECT preferred_provider FROM club_merchant_payment_preferences WHERE tenant_id=$1`,[auth.user.tenantId]);
 return NextResponse.json({provider:r.rows[0]?.preferred_provider||'asaas',mercadoPagoCheckoutAvailable:process.env.CLUB_MP_CHECKOUT_ENABLED==='true'});
}
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,['owner']);if('errorResponse' in auth)return auth.errorResponse;
 if(!pool)return NextResponse.json({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},{status:503});
 const parsed=schema.safeParse(await req.json().catch(()=>null));if(!parsed.success)return NextResponse.json({error:'Escolha uma conta de pagamentos válida.'},{status:400});
 if(parsed.data.provider==='mercadopago' && process.env.CLUB_MP_CHECKOUT_ENABLED!=='true')return NextResponse.json({error:'O Mercado Pago ainda não está disponível para receber pagamentos dos clubes.'},{status:409});
 await pool.query(`INSERT INTO club_merchant_payment_preferences(tenant_id,preferred_provider) VALUES($1,$2) ON CONFLICT(tenant_id) DO UPDATE SET preferred_provider=EXCLUDED.preferred_provider,updated_at=now()`,[auth.user.tenantId,parsed.data.provider]);
 return NextResponse.json({provider:parsed.data.provider});
}
