import {NextRequest,NextResponse} from 'next/server';
import {z} from 'zod';
import {requireAuth} from '@/lib/auth';
import {pool} from '@/lib/db';
import {createClubMercadoPagoPix} from '@/lib/club-mercadopago-pix';
import {enforceRateLimit,rateLimitResponse,rateLimitDimensions,RATE_LIMITS} from '@/lib/rate-limit';
import {securityHeaders} from '@/lib/security';
import {getClubPaymentReadiness} from '@/lib/club-payment-readiness';
const schema=z.object({planId:z.string().uuid(),customerId:z.string().uuid(),checkoutKey:z.string().regex(/^[A-Za-z0-9_-]{20,120}$/),cpfCnpj:z.string().min(11).max(20),termsAccepted:z.literal(true)}).strict();
const reply=(value:unknown,status=200)=>securityHeaders(NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}}));
/** Assisted Pix checkout only. Merchant receives payment directly. */
export async function POST(req:NextRequest){
 const auth=await requireAuth(req,['owner','reception']);if('errorResponse' in auth)return auth.errorResponse;
 if(process.env.CLUB_MP_PIX_CHECKOUT_ENABLED!=='true')return reply({error:'Checkout Mercado Pago ainda não homologado'},409);
 if(!pool)return reply({error:'Serviço temporariamente indisponível. Tente novamente em instantes.'},503);
 const rate=await enforceRateLimit(req,RATE_LIMITS.panelCreate,rateLimitDimensions(req,{type:'user',value:auth.user.id},{type:'tenant',value:auth.user.tenantId}));
 if(!rate.allowed)return rateLimitResponse(rate);
 const parsed=schema.safeParse(await req.json().catch(()=>null));if(!parsed.success)return reply({error:'Dados inválidos'},400);
 const paymentReadiness=await getClubPaymentReadiness(pool,auth.user.tenantId);
 if(!paymentReadiness.enabled)return reply({error:'Cobrança não configurada. O clube pode ficar publicado e visível, mas não é possível criar assinaturas ou pagamentos até conectar uma conta.'},409);
 try{return reply({checkout:await createClubMercadoPagoPix(pool,{tenantId:auth.user.tenantId,...parsed.data})},201)}
 catch(e){console.error('[club-mp-pix]',e instanceof Error?e.name:'unknown');return reply({error:'Falha ao iniciar cobrança. Consulte a assinatura existente antes de tentar novamente.'},502)}
}
