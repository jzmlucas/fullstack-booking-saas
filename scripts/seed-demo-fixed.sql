-- ============================================================================
-- Seed fixo inventado para o simulador (PostgreSQL)
-- Login painel: ze@barbeariadoze.com / senha123
-- ============================================================================

-- Owner
INSERT INTO tenant_members (id, tenant_id, name, email, password_hash, role)
VALUES (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'b1e7f3c4-1111-4000-8000-000000000001',
  'Zé da Barbearia',
  'ze@barbeariadoze.com',
  '$2b$10$MMz2p4SEsyDEqZYwl/TMnuU7MUOIGbU91ruLdxdWLVxj8.2pKkXm.',
  'owner'
) ON CONFLICT (tenant_id, email) DO UPDATE
  SET password_hash = EXCLUDED.password_hash, name = EXCLUDED.name;

-- Tema
UPDATE tenants
   SET primary_color = COALESCE(primary_color, '#71e587'),
       theme_preset  = COALESCE(theme_preset, 'default-green'),
       logo_url      = COALESCE(logo_url, 'https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=300&q=80')
 WHERE slug = 'barbearia-do-ze';

-- Clientes fixos
INSERT INTO customers (id, tenant_id, name, phone, email, consent_messages)
VALUES
  ('cust0001-0001-0001-0001-000000000001', 'b1e7f3c4-1111-4000-8000-000000000001', 'Marcos Oliveira', '+5511987654321', 'marcos@email.com', true),
  ('cust0002-0002-0002-0002-000000000002', 'b1e7f3c4-1111-4000-8000-000000000001', 'Ana Souza', '+5511976543210', 'ana@email.com', true),
  ('cust0003-0003-0003-0003-000000000003', 'b1e7f3c4-1111-4000-8000-000000000001', 'Pedro Santos', '+5511965432109', 'pedro@email.com', true),
  ('cust0004-0004-0004-0004-000000000004', 'b1e7f3c4-1111-4000-8000-000000000001', 'Juliana Costa', '+5511954321098', 'juliana@email.com', true),
  ('cust0005-0005-0005-0005-000000000005', 'b1e7f3c4-1111-4000-8000-000000000001', 'Carlos Mendes', '+5511943210987', 'carlos@email.com', true)
ON CONFLICT (id) DO NOTHING;

-- Expediente Ricardo (segunda a sábado)
INSERT INTO availability_rules (tenant_id, professional_id, day_of_week, is_working, start_time, end_time, break_start_time, break_end_time)
SELECT
  'b1e7f3c4-1111-4000-8000-000000000001',
  '11111111-1111-1111-1111-111111111111',
  d,
  (d BETWEEN 1 AND 6),
  '09:00'::time,
  CASE WHEN d = 6 THEN '18:00'::time ELSE '19:00'::time END,
  '12:00'::time,
  '13:00'::time
FROM generate_series(0, 6) AS d
WHERE NOT EXISTS (
  SELECT 1 FROM availability_rules ar
  WHERE ar.professional_id = '11111111-1111-1111-1111-111111111111'
    AND ar.day_of_week = d
);

-- Agendamentos inventados fixos (relativos a HOJE no fuso America/Sao_Paulo)
DO $$
DECLARE
  t_id      UUID := 'b1e7f3c4-1111-4000-8000-000000000001';
  p_ricardo UUID := '11111111-1111-1111-1111-111111111111';
  p_leo     UUID := '22222222-2222-2222-2222-222222222222';
  s_corte   UUID := '33333333-3333-3333-3333-333333333333';
  s_barba   UUID := '44444444-4444-4444-4444-444444444444';
  s_combo   UUID := '55555555-5555-5555-5555-555555555555';
  base_date DATE := (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  DELETE FROM appointments WHERE tenant_id = t_id AND notes LIKE 'demo-fixed%';

  INSERT INTO appointments (id, tenant_id, professional_id, service_id, customer_id, start_at, end_at, service_name, duration_minutes, price_cents, service_version, status, cancel_token, notes)
  VALUES
    ('a0000001-0001-0001-0001-000000000001', t_id, p_ricardo, s_corte, 'cust0001-0001-0001-0001-000000000001',
     (base_date + TIME '10:00') AT TIME ZONE 'America/Sao_Paulo',
     (base_date + TIME '10:30') AT TIME ZONE 'America/Sao_Paulo',
     'Corte Tradicional', 30, 4500, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-1'),

    ('a0000002-0002-0002-0002-000000000002', t_id, p_ricardo, s_barba, 'cust0002-0002-0002-0002-000000000002',
     (base_date + TIME '11:00') AT TIME ZONE 'America/Sao_Paulo',
     (base_date + TIME '11:30') AT TIME ZONE 'America/Sao_Paulo',
     'Barba Terapia com Toalha Quente', 30, 3500, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-2'),

    ('a0000003-0003-0003-0003-000000000003', t_id, p_leo, s_combo, 'cust0003-0003-0003-0003-000000000003',
     (base_date + TIME '14:00') AT TIME ZONE 'America/Sao_Paulo',
     (base_date + TIME '15:00') AT TIME ZONE 'America/Sao_Paulo',
     'Combo Cabelo + Barba Completo', 60, 7000, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-3'),

    ('a0000004-0004-0004-0004-000000000004', t_id, p_ricardo, s_corte, 'cust0004-0004-0004-0004-000000000004',
     (base_date + TIME '15:30') AT TIME ZONE 'America/Sao_Paulo',
     (base_date + TIME '16:00') AT TIME ZONE 'America/Sao_Paulo',
     'Corte Tradicional', 30, 4500, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-4'),

    ('a0000005-0005-0005-0005-000000000005', t_id, p_leo, s_barba, 'cust0005-0005-0005-0005-000000000005',
     ((base_date + 1) + TIME '09:30') AT TIME ZONE 'America/Sao_Paulo',
     ((base_date + 1) + TIME '10:00') AT TIME ZONE 'America/Sao_Paulo',
     'Barba Terapia com Toalha Quente', 30, 3500, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-5'),

    ('a0000006-0006-0006-0006-000000000006', t_id, p_ricardo, s_combo, 'cust0001-0001-0001-0001-000000000001',
     ((base_date + 1) + TIME '11:00') AT TIME ZONE 'America/Sao_Paulo',
     ((base_date + 1) + TIME '12:00') AT TIME ZONE 'America/Sao_Paulo',
     'Combo Cabelo + Barba Completo', 60, 7000, 1, 'confirmed', 'tok_' || replace(gen_random_uuid()::text, '-', ''), 'demo-fixed-6')
  ON CONFLICT (id) DO NOTHING;
END $$;

-- Demo: antecedência mínima baixa para facilitar testes no simulador
UPDATE tenants
   SET min_lead_hours = 0,
       max_lead_days = 30,
       slot_step_minutes = 30
 WHERE slug = 'barbearia-do-ze';
