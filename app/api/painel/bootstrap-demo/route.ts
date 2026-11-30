import { timingSafeEqual, createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { securityHeaders, clientIpFrom } from "@/lib/security";
import { enforceRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { pool } from "@/lib/db";

function secretEqual(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}
/**
 * Garante que a Barbearia do Zé e os dados de demo existem no PostgreSQL.
 * Seguro chamar várias vezes (idempotente).
 */
export async function POST(request: NextRequest) {
  if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const secret = process.env.INTERNAL_CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
  if (!secret || !secretEqual(supplied, secret)) return securityHeaders(NextResponse.json({ error: "Não autorizado." }, { status: 401 }));
  const rate = await enforceRateLimit(request, { name: "internal-bootstrap", limit: 5, windowSeconds: 15 * 60 }, [
    { type: "ip", value: clientIpFrom(request) },
  ]);
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));
  if (!pool) {
    return securityHeaders(NextResponse.json({
      ok: true,
      mode: "memory",
      message: "Sem DATABASE_URL — usando dados em memória.",
    }));
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    await client.query(
      `INSERT INTO tenants (
         id, slug, name, description, timezone, plan, subscription_status,
         slot_step_minutes, min_lead_hours, max_lead_days, primary_color, theme_preset, logo_url
       ) VALUES (
         'b1e7f3c4-1111-4000-8000-000000000001',
         'barbearia-do-ze',
         'Barbearia do Zé',
         'Cortes clássicos, barba na toalha quente e atendimento em São Paulo.',
         'America/Sao_Paulo', 'profissional', 'trialing',
         30, 0, 30, '#71e587', 'default-green',
         'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=300&q=80'
       )
       ON CONFLICT (slug) DO UPDATE SET
         min_lead_hours = 0,
         subscription_status = 'trialing',
         primary_color = COALESCE(tenants.primary_color, '#71e587')`
    );

    await client.query(
      `INSERT INTO tenant_members (id, tenant_id, name, email, password_hash, role)
       VALUES (
         'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
         'b1e7f3c4-1111-4000-8000-000000000001',
         'Zé da Barbearia',
         'ze@barbeariadoze.com',
         '$2b$12$T5P.Xn8lnk20b8NNWSldn.2uaKd9rsd7HS6Lqy0kSBStoTHGmRaq6',
         'owner'
       )
       ON CONFLICT (tenant_id, email) DO UPDATE SET name = EXCLUDED.name, role = 'owner'`
    );

    await client.query(
      `INSERT INTO professionals (id, tenant_id, name, bio, is_active, has_custom_schedule)
       VALUES
         ('11111111-1111-1111-1111-111111111111', 'b1e7f3c4-1111-4000-8000-000000000001',
          'Ricardo Barbeiro', 'Especialista em degrade e tesoura.', true, false),
         ('22222222-2222-2222-2222-222222222222', 'b1e7f3c4-1111-4000-8000-000000000001',
          'Leonardo Costa', 'Barba terapia com toalha quente.', true, false)
       ON CONFLICT (id) DO UPDATE SET is_active = true, has_custom_schedule = false`
    );

    await client.query(
      `INSERT INTO services (id, tenant_id, name, description, duration_minutes, price_cents, is_active, version)
       VALUES
         ('33333333-3333-3333-3333-333333333333', 'b1e7f3c4-1111-4000-8000-000000000001',
          'Corte Tradicional', 'Corte completo na tesoura ou máquina.', 30, 4500, true, 1),
         ('44444444-4444-4444-4444-444444444444', 'b1e7f3c4-1111-4000-8000-000000000001',
          'Barba Terapia com Toalha Quente', 'Desenho da barba com toalha e hidratação.', 30, 3500, true, 1),
         ('55555555-5555-5555-5555-555555555555', 'b1e7f3c4-1111-4000-8000-000000000001',
          'Combo Cabelo + Barba Completo', 'Pacote corte de cabelo e barba.', 60, 7000, true, 1)
       ON CONFLICT (id) DO UPDATE SET is_active = true`
    );

    await client.query(
      `INSERT INTO professional_services (tenant_id, professional_id, service_id)
       SELECT 'b1e7f3c4-1111-4000-8000-000000000001', p.id, s.id
         FROM professionals p
         CROSS JOIN services s
        WHERE p.tenant_id = 'b1e7f3c4-1111-4000-8000-000000000001'
          AND s.tenant_id = 'b1e7f3c4-1111-4000-8000-000000000001'
       ON CONFLICT DO NOTHING`
    );

    await client.query(
      `INSERT INTO tenant_business_hours (tenant_id, day_of_week, is_open, open_time, close_time, break_start_time, break_end_time)
       SELECT
         'b1e7f3c4-1111-4000-8000-000000000001',
         d,
         d <> 0,
         '09:00'::time,
         CASE WHEN d = 6 THEN '18:00'::time ELSE '19:00'::time END,
         '12:00'::time,
         '13:00'::time
       FROM generate_series(0, 6) AS d
       ON CONFLICT (tenant_id, day_of_week) DO UPDATE
         SET is_open = EXCLUDED.is_open,
             open_time = EXCLUDED.open_time,
             close_time = EXCLUDED.close_time`
    );

    await client.query(
      `INSERT INTO customers (id, tenant_id, name, phone, email, consent_messages)
       VALUES
         ('cust0001-0001-0001-0001-000000000001', 'b1e7f3c4-1111-4000-8000-000000000001', 'Marcos Oliveira', '+5511987654321', 'marcos@email.com', true),
         ('cust0002-0002-0002-0002-000000000002', 'b1e7f3c4-1111-4000-8000-000000000001', 'Ana Souza', '+5511976543210', 'ana@email.com', true),
         ('cust0003-0003-0003-0003-000000000003', 'b1e7f3c4-1111-4000-8000-000000000001', 'Pedro Santos', '+5511965432109', 'pedro@email.com', true),
         ('cust0004-0004-0004-0004-000000000004', 'b1e7f3c4-1111-4000-8000-000000000001', 'Juliana Costa', '+5511954321098', 'juliana@email.com', true),
         ('cust0005-0005-0005-0005-000000000005', 'b1e7f3c4-1111-4000-8000-000000000001', 'Carlos Mendes', '+5511943210987', 'carlos@email.com', true)
       ON CONFLICT (id) DO NOTHING`
    );

    await client.query(`
      DO $$
      DECLARE
        t_id UUID := 'b1e7f3c4-1111-4000-8000-000000000001';
        base_date DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date;
      BEGIN
        DELETE FROM appointments WHERE tenant_id = t_id AND notes LIKE 'demo-fixed%';

        INSERT INTO appointments (
          id, tenant_id, professional_id, service_id, customer_id,
          start_at, end_at, service_name, duration_minutes, price_cents,
          service_version, status, cancel_token, notes
        ) VALUES
          ('a0000001-0001-0001-0001-000000000001', t_id, '11111111-1111-1111-1111-111111111111',
           '33333333-3333-3333-3333-333333333333', 'cust0001-0001-0001-0001-000000000001',
           (base_date + TIME '10:00') AT TIME ZONE 'America/Sao_Paulo',
           (base_date + TIME '10:30') AT TIME ZONE 'America/Sao_Paulo',
           'Corte Tradicional', 30, 4500, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-1'),
          ('a0000002-0002-0002-0002-000000000002', t_id, '11111111-1111-1111-1111-111111111111',
           '44444444-4444-4444-4444-444444444444', 'cust0002-0002-0002-0002-000000000002',
           (base_date + TIME '11:00') AT TIME ZONE 'America/Sao_Paulo',
           (base_date + TIME '11:30') AT TIME ZONE 'America/Sao_Paulo',
           'Barba Terapia com Toalha Quente', 30, 3500, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-2'),
          ('a0000003-0003-0003-0003-000000000003', t_id, '22222222-2222-2222-2222-222222222222',
           '55555555-5555-5555-5555-555555555555', 'cust0003-0003-0003-0003-000000000003',
           (base_date + TIME '14:00') AT TIME ZONE 'America/Sao_Paulo',
           (base_date + TIME '15:00') AT TIME ZONE 'America/Sao_Paulo',
           'Combo Cabelo + Barba Completo', 60, 7000, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-3'),
          ('a0000004-0004-0004-0004-000000000004', t_id, '11111111-1111-1111-1111-111111111111',
           '33333333-3333-3333-3333-333333333333', 'cust0004-0004-0004-0004-000000000004',
           (base_date + TIME '15:30') AT TIME ZONE 'America/Sao_Paulo',
           (base_date + TIME '16:00') AT TIME ZONE 'America/Sao_Paulo',
           'Corte Tradicional', 30, 4500, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-4')
        ON CONFLICT (id) DO NOTHING;
      END $$;
    `);

    await client.query("COMMIT");
    return securityHeaders(NextResponse.json({ ok: true, message: "Demonstração pronta para usar." }));
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("[bootstrap-demo]", err);
    return securityHeaders(NextResponse.json(
      { ok: false, error: "Falha ao preparar demo" },
      { status: 500 }
    ));
  } finally {
    client.release();
  }
}
