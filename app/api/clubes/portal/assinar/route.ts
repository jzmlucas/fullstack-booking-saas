import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { pool } from '@/lib/db';
import { clubPortalIdentity } from '@/lib/club-portal';
import { createClubCheckout } from '@/lib/club-checkout';
import { createClubMercadoPagoCheckout } from '@/lib/club-mercadopago-checkout';
import { clientIpFrom, securityHeaders } from '@/lib/security';
import { consumeAuthRateLimit } from '@/lib/auth-rate-limit';
import { clubCustomerIdentity, provisionClubCustomer } from '@/lib/club-customer-account';
import { getClubPaymentReadiness } from '@/lib/club-payment-readiness';

const schema = z.object({ planId: z.string().uuid(), billingType: z.enum(['PIX', 'BOLETO','CREDIT_CARD']), cpfCnpj: z.string().regex(/^[\d.\-/ ]{11,20}$/).optional(), checkoutKey: z.string().regex(/^[A-Za-z0-9_-]{20,120}$/), termsAccepted: z.literal(true) }).strict();
const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status }));

export async function POST(req: NextRequest) {
  if (!pool) return reply({ error: 'Serviço indisponível' }, 503);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: 'Confira os dados da contratação.' }, 400);
  const plan = await pool.query(`SELECT tenant_id FROM club_plans WHERE id=$1 AND status='published'`, [parsed.data.planId]);
  if (!plan.rows[0]) return reply({ error: 'Clube indisponível.' }, 404);
  const tenantId = plan.rows[0].tenant_id;
  const account = await clubCustomerIdentity(req);
  let identity = await clubPortalIdentity(req, tenantId);
  if (!account && !identity) return reply({ error: 'Entre novamente para contratar.' }, 401);
  const limit = await consumeAuthRateLimit([`club-checkout-customer:${account?.id || identity?.customerId}`, `club-checkout-ip:${clientIpFrom(req)}`], 5);
  if (!limit.ok) return reply({ error: 'Aguarde antes de tentar outra contratação.' }, 429);
  const paymentReadiness = await getClubPaymentReadiness(pool, tenantId);
  if (!paymentReadiness.enabled) return reply({ error: 'Este clube está visível, mas ainda não aceita assinaturas ou pagamentos online porque o estabelecimento não configurou a cobrança.' }, 409);
  const { planId, billingType, checkoutKey, cpfCnpj } = parsed.data;
  if (account && !identity) {
    try {
      const customerId = await provisionClubCustomer(pool, account, tenantId);
      identity = {tenantId,customerId};
    } catch (error) {
      if (error instanceof Error && error.message === 'CUSTOMER_PHONE_ALREADY_EXISTS')
        return reply({ error: 'Este WhatsApp já consta neste estabelecimento. Peça ao estabelecimento para confirmar o vínculo antes de contratar.' }, 409);
      console.error('[club-portal-customer-link]', error instanceof Error ? error.name : 'unknown');
      return reply({ error: 'Não foi possível preparar seu cadastro neste estabelecimento.' }, 500);
    }
  }
  if (!identity || !account && !cpfCnpj) return reply({ error: 'Informe o CPF ou CNPJ de cobrança.' }, 400);
  const existing = await pool.query(`SELECT id,status,checkout_state FROM club_subscriptions WHERE tenant_id=$1 AND customer_id=$2 AND plan_id=$3
    AND status IN ('pending','active','grace','suspended','cancel_at_period_end') ORDER BY created_at DESC LIMIT 1`, [identity.tenantId, identity.customerId, planId]);
  if (existing.rows[0] && existing.rows[0].checkout_state !== 'provider_pending') return reply({ error: 'Você já possui uma assinatura ou solicitação para este clube.' }, 409);
  if (existing.rows[0] && existing.rows[0].checkout_state === 'provider_pending') return reply({ error: 'Sua solicitação está em processamento. Aguarde a confirmação antes de tentar novamente.' }, 409);
  try {
    const preference=await pool.query(`SELECT preferred_provider FROM club_merchant_payment_preferences WHERE tenant_id=$1`,[identity.tenantId]);
    const useMp=preference.rows[0]?.preferred_provider==='mercadopago';
    const checkout = useMp
      ? await createClubMercadoPagoCheckout(pool,{tenantId:identity.tenantId,customerId:identity.customerId,planId,checkoutKey,cpfCnpj:account?.cpf || cpfCnpj!,billingType:billingType==='BOLETO'?'PIX':billingType})
      : await createClubCheckout(pool, { tenantId: identity.tenantId, customerId: identity.customerId, planId, billingType:billingType==='CREDIT_CARD'?'PIX':billingType, checkoutKey, cpfCnpj: account?.cpf || cpfCnpj! });
    return reply({ checkout, message: 'Solicitação recebida. Os benefícios serão liberados após a confirmação do pagamento.' }, checkout.reused ? 200 : 201);
  } catch (error) {
    console.error('[club-portal-checkout]', error instanceof Error ? error.name : 'unknown');
    return reply({ error: 'Não foi possível iniciar a contratação. Consulte suas assinaturas antes de tentar novamente.' }, 502);
  }
}
