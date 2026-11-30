import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { pool } from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { clientIpFrom, securityHeaders } from '@/lib/security';
import { consumeAuthRateLimit } from '@/lib/auth-rate-limit';
import { hashClubPortalToken, newClubPortalToken } from '@/lib/club-portal';
import { normalizePhoneE164 } from '@/lib/utils';

const schema = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,100}$/), planSlug: z.string().regex(/^[a-z0-9-]{1,100}$/).optional().or(z.literal("")), name: z.string().trim().min(2).max(255), phone: z.string().min(10).max(30), email: z.string().email().max(255) }).strict();
const reply = (body: unknown, status = 200) => securityHeaders(NextResponse.json(body, { status }));
const message = 'Se os dados puderem ser cadastrados, enviaremos um link de acesso ao e-mail informado.';

export async function POST(req: NextRequest) {
  if (!pool) return reply({ error: 'Serviço indisponível' }, 503);
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return reply({ error: 'Confira nome, telefone e e-mail.' }, 400);
  const { slug, name } = parsed.data;
  const email = parsed.data.email.trim().toLowerCase();
  const phone = normalizePhoneE164(parsed.data.phone);
  if (!/^\+55\d{10,11}$/.test(phone)) return reply({ error: 'Informe um celular ou telefone válido com DDD.' }, 400);
  const limit = await consumeAuthRateLimit([`club-register-ip:${clientIpFrom(req)}`, `club-register-email:${hashClubPortalToken(email)}`], 3);
  if (!limit.ok) return reply({ error: 'Aguarde antes de tentar novamente.' }, 429);
  try {
    const tenant = await pool.query('SELECT id FROM tenants WHERE slug=$1', [slug]);
    if (!tenant.rowCount) return reply({ error: 'Estabelecimento não encontrado. Confira o nome no endereço da página.' }, 404);
    const tenantId = tenant.rows[0].id;
    const existingEmail = await pool.query('SELECT id,email FROM customers WHERE tenant_id=$1 AND LOWER(email)=$2 ORDER BY created_at DESC LIMIT 1', [tenantId, email]);
    let customerId: string | undefined = existingEmail.rows[0]?.id;
    if (!customerId) {
      const existingPhone = await pool.query('SELECT id,email FROM customers WHERE tenant_id=$1 AND phone=$2', [tenantId, phone]);
      if (existingPhone.rowCount) return reply({ success: true, message });
      const inserted = await pool.query(`INSERT INTO customers(tenant_id,name,phone,email,consent_messages)
        VALUES($1,$2,$3,$4,false) ON CONFLICT (tenant_id,phone) DO NOTHING RETURNING id`, [tenantId, name, phone, email]);
      customerId = inserted.rows[0]?.id;
    }
    if (!customerId) return reply({ success: true, message });
    const token = newClubPortalToken();
    await pool.query(`INSERT INTO club_portal_login_tokens(tenant_id,customer_id,token_hash,expires_at)
      VALUES($1,$2,$3,NOW()+INTERVAL '15 minutes')`, [tenantId, customerId, hashClubPortalToken(token)]);
    const origin = (process.env.NODE_ENV === 'production' ? process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000' : req.nextUrl.origin || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
    const url = `${origin}/${encodeURIComponent(slug)}/clubes?token=${encodeURIComponent(token)}${parsed.data.planSlug ? `&plano=${encodeURIComponent(parsed.data.planSlug)}` : ""}`;
    await sendEmail({ to: email, subject: 'Confirme seu acesso ao clube', html: `<p>Para confirmar seu e-mail e acessar os clubes, use este link válido por 15 minutos:</p><p><a href="${url}">Acessar clubes</a></p><p>Se não solicitou, ignore esta mensagem.</p>` });
  } catch (error) {
    console.error('[club-portal-register]', error);
  }
  return reply({ success: true, message });
}
