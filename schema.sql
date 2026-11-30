-- FolhaAgenda v1.0.0: schema inicial para bancos novos.
-- Requer PostgreSQL 16 com btree_gist e pgvector.
-- Bancos existentes exigem migração de transição; não reaplique este baseline.

-- Source: 001_initial_schema.sql
-- ============================================================================
-- Migração 001: Esquema Inicial Multi-Tenant com Prevenção de Conflito
-- ============================================================================

-- Tentativa de ativar btree_gist caso esteja instalado (contrib)
DO $$ 
BEGIN 
  CREATE EXTENSION IF NOT EXISTS btree_gist;
EXCEPTION 
  WHEN OTHERS THEN 
    RAISE NOTICE 'Extensão btree_gist não disponível no momento. Prosseguindo com validação por aplicação.';
END $$;

-- 1. Estabelecimentos (Tenants)
CREATE TABLE IF NOT EXISTS tenants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    logo_url TEXT,
    timezone VARCHAR(50) NOT NULL DEFAULT 'America/Sao_Paulo',
    plan VARCHAR(20) NOT NULL DEFAULT 'solo' CHECK (plan IN ('solo', 'equipe', 'negocio')),
    subscription_status VARCHAR(20) NOT NULL DEFAULT 'trialing' CHECK (subscription_status IN ('trialing', 'active', 'past_due', 'suspended', 'canceled')),
    asaas_customer_id VARCHAR(100),
    asaas_subscription_id VARCHAR(100),
    slot_step_minutes INTEGER NOT NULL DEFAULT 30 CHECK (slot_step_minutes IN (15, 30)),
    min_lead_hours INTEGER NOT NULL DEFAULT 2,
    max_lead_days INTEGER NOT NULL DEFAULT 60,
    trial_ends_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '14 days'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenants_slug ON tenants(slug);

-- 2. Membros da Equipe / Usuários do Painel
CREATE TABLE IF NOT EXISTS tenant_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('owner', 'reception', 'staff')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(tenant_id, email)
);

CREATE INDEX IF NOT EXISTS idx_tenant_members_tenant_id ON tenant_members(tenant_id);

-- 3. Profissionais
CREATE TABLE IF NOT EXISTS professionals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    avatar_url TEXT,
    bio TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    user_id UUID REFERENCES tenant_members(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_professionals_tenant_id ON professionals(tenant_id);

-- 4. Serviços
CREATE TABLE IF NOT EXISTS services (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes >= 5 AND duration_minutes <= 480 AND duration_minutes % 5 = 0),
    buffer_before_minutes INTEGER NOT NULL DEFAULT 0,
    buffer_after_minutes INTEGER NOT NULL DEFAULT 0,
    price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
    is_active BOOLEAN NOT NULL DEFAULT true,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_services_tenant_id ON services(tenant_id);

-- 5. Vínculo Profissional - Serviço
CREATE TABLE IF NOT EXISTS professional_services (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    service_id UUID NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    custom_duration_minutes INTEGER,
    custom_price_cents INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(tenant_id, professional_id, service_id)
);

CREATE INDEX IF NOT EXISTS idx_prof_services ON professional_services(tenant_id, professional_id);

-- 6. Horário Semanal do Profissional (Expediente)
CREATE TABLE IF NOT EXISTS availability_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    break_start_time TIME,
    break_end_time TIME,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(tenant_id, professional_id, day_of_week)
);

CREATE INDEX IF NOT EXISTS idx_avail_rules ON availability_rules(tenant_id, professional_id, day_of_week);

-- 7. Folgas e Bloqueios de Agenda
CREATE TABLE IF NOT EXISTS time_off (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ NOT NULL,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_time_off ON time_off(tenant_id, professional_id, start_at, end_at);

-- 8. Clientes Finais
CREATE TABLE IF NOT EXISTS customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(255),
    consent_messages BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(tenant_id, phone)
);

CREATE INDEX IF NOT EXISTS idx_customers_tenant_phone ON customers(tenant_id, phone);

-- 9. Agendamentos
CREATE TABLE IF NOT EXISTS appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    professional_id UUID NOT NULL REFERENCES professionals(id) ON DELETE RESTRICT,
    service_id UUID NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    start_at TIMESTAMPTZ NOT NULL,
    end_at TIMESTAMPTZ NOT NULL,
    during TSTZRANGE GENERATED ALWAYS AS (tstzrange(start_at, end_at, '[)')) STORED,
    
    service_name VARCHAR(255) NOT NULL,
    duration_minutes INTEGER NOT NULL,
    price_cents INTEGER NOT NULL,
    service_version INTEGER NOT NULL,
    
    status VARCHAR(20) NOT NULL CHECK (status IN ('hold', 'confirmed', 'completed', 'no_show', 'cancelled', 'expired')),
    hold_expires_at TIMESTAMPTZ,
    cancel_token VARCHAR(64) UNIQUE NOT NULL,
    idempotency_key VARCHAR(128),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    
    UNIQUE(tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_appointments_tenant_prof ON appointments(tenant_id, professional_id, start_at);
CREATE INDEX IF NOT EXISTS idx_appointments_cancel_token ON appointments(cancel_token);

-- Tentar criar a restrição sem_sobreposicao caso btree_gist esteja disponível
DO $$ 
BEGIN 
  ALTER TABLE appointments 
    ADD CONSTRAINT sem_sobreposicao 
    EXCLUDE USING gist (professional_id WITH =, during WITH &&) 
    WHERE (status IN ('hold', 'confirmed'));
EXCEPTION 
  WHEN OTHERS THEN 
    RAISE NOTICE 'Constraint de exclusão GIST não pôde ser aplicada (btree_gist ausente). O sistema utilizará a validação atômica por transação.';
END $$;

-- 10. Notificações
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
    channel VARCHAR(20) NOT NULL CHECK (channel IN ('whatsapp', 'email')),
    template VARCHAR(50) NOT NULL,
    recipient VARCHAR(255) NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
    error_message TEXT,
    sent_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 11. Eventos de Cobrança (Asaas)
CREATE TABLE IF NOT EXISTS billing_events (
    id VARCHAR(128) PRIMARY KEY,
    tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
    event_type VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 12. Auditoria
CREATE TABLE IF NOT EXISTS audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    actor_id VARCHAR(100) NOT NULL,
    actor_type VARCHAR(20) NOT NULL,
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(100) NOT NULL,
    previous_state JSONB,
    new_state JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Source: 003_add_audit_and_triggers.sql
-- ============================================================================
-- Migração 003: Gatilhos de Atualização Automática e Índices de Performance
-- ============================================================================

CREATE OR REPLACE FUNCTION trigger_set_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS set_timestamp_tenants ON tenants;
CREATE TRIGGER set_timestamp_tenants
BEFORE UPDATE ON tenants
FOR EACH ROW
EXECUTE PROCEDURE trigger_set_timestamp();

DROP TRIGGER IF EXISTS set_timestamp_services ON services;
CREATE TRIGGER set_timestamp_services
BEFORE UPDATE ON services
FOR EACH ROW
EXECUTE PROCEDURE trigger_set_timestamp();

DROP TRIGGER IF EXISTS set_timestamp_appointments ON appointments;
CREATE TRIGGER set_timestamp_appointments
BEFORE UPDATE ON appointments
FOR EACH ROW
EXECUTE PROCEDURE trigger_set_timestamp();

-- Source: 004_add_customer_notes.sql
-- ============================================================================
-- Migração 004: ADICIONAR CAMPO DE NOTAS E OBSERVAÇÕES AO CLIENTE
-- ============================================================================

ALTER TABLE customers ADD COLUMN IF NOT EXISTS notes TEXT;

-- Source: 005_add_tenant_custom_theme.sql
-- ============================================================================
-- Migração 005: PERSONALIZAÇÃO DE TEMA E CORES POR ESTABELECIMENTO
-- ============================================================================

ALTER TABLE tenants
ADD COLUMN IF NOT EXISTS primary_color VARCHAR(20) NOT NULL DEFAULT '#71e587',
ADD COLUMN IF NOT EXISTS theme_preset VARCHAR(50) NOT NULL DEFAULT 'default-green';

-- Source: 006_add_establishment_hours_and_custom_schedule.sql
-- ============================================================================
-- Migração 006: Horários de Funcionamento do Estabelecimento e Almoço por Profissional
-- ============================================================================

-- 1. Tabela de Horário de Funcionamento e Almoço Padrão do Estabelecimento
CREATE TABLE IF NOT EXISTS tenant_business_hours (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    is_open BOOLEAN NOT NULL DEFAULT true,
    open_time TIME NOT NULL DEFAULT '09:00',
    close_time TIME NOT NULL DEFAULT '19:00',
    break_start_time TIME DEFAULT '12:00',
    break_end_time TIME DEFAULT '13:00',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(tenant_id, day_of_week)
);

CREATE INDEX IF NOT EXISTS idx_tenant_business_hours ON tenant_business_hours(tenant_id, day_of_week);

-- 2. Adicionar indicador de horário personalizado no profissional
ALTER TABLE professionals
ADD COLUMN IF NOT EXISTS has_custom_schedule BOOLEAN NOT NULL DEFAULT false;

-- 3. Adicionar is_working na tabela de regras individuais de disponibilidade
ALTER TABLE availability_rules
ADD COLUMN IF NOT EXISTS is_working BOOLEAN NOT NULL DEFAULT true;

-- 4. Seed de horário padrão para os estabelecimentos existentes
INSERT INTO tenant_business_hours (tenant_id, day_of_week, is_open, open_time, close_time, break_start_time, break_end_time)
SELECT
    t.id,
    d.day_of_week,
    CASE WHEN d.day_of_week = 0 THEN false ELSE true END AS is_open,
    '09:00'::TIME AS open_time,
    CASE WHEN d.day_of_week = 6 THEN '18:00'::TIME ELSE '19:00'::TIME END AS close_time,
    '12:00'::TIME AS break_start_time,
    '13:00'::TIME AS break_end_time
FROM tenants t
CROSS JOIN (
    SELECT generate_series(0, 6) AS day_of_week
) d
ON CONFLICT (tenant_id, day_of_week) DO NOTHING;

-- Source: 007_harden_booking_schedule.sql
-- ============================================================================
-- Migração 007: Blindagem do motor de agenda e suporte a HOLD sem cliente
-- ============================================================================

-- Um HOLD ainda não possui cliente. O cliente só é criado/vinculado na confirmação.
ALTER TABLE appointments
  ALTER COLUMN customer_id DROP NOT NULL;

-- Validações estruturais dos horários da casa.
ALTER TABLE tenant_business_hours
  DROP CONSTRAINT IF EXISTS tenant_business_hours_valid_range;

ALTER TABLE tenant_business_hours
  ADD CONSTRAINT tenant_business_hours_valid_range
  CHECK (
    NOT is_open OR open_time < close_time
  );

ALTER TABLE tenant_business_hours
  DROP CONSTRAINT IF EXISTS tenant_business_hours_valid_break;

ALTER TABLE tenant_business_hours
  ADD CONSTRAINT tenant_business_hours_valid_break
  CHECK (
    (break_start_time IS NULL AND break_end_time IS NULL)
    OR (
      break_start_time IS NOT NULL
      AND break_end_time IS NOT NULL
      AND break_start_time < break_end_time
      AND break_start_time >= open_time
      AND break_end_time <= close_time
    )
  );

-- Regras personalizadas também precisam representar um intervalo válido.
ALTER TABLE availability_rules
  DROP CONSTRAINT IF EXISTS availability_rules_valid_range;

ALTER TABLE availability_rules
  ADD CONSTRAINT availability_rules_valid_range
  CHECK (
    NOT is_working
    OR start_time < end_time
  );

ALTER TABLE availability_rules
  DROP CONSTRAINT IF EXISTS availability_rules_valid_break;

ALTER TABLE availability_rules
  ADD CONSTRAINT availability_rules_valid_break
  CHECK (
    NOT is_working
    OR (
      (break_start_time IS NULL AND break_end_time IS NULL)
      OR (
        break_start_time IS NOT NULL
        AND break_end_time IS NOT NULL
        AND break_start_time < break_end_time
        AND break_start_time >= start_time
        AND break_end_time <= end_time
      )
    )
  );

-- Source: 008_fix_demo_professional_services.sql
-- ============================================================================
-- Migração 008: Vínculos profissional/serviço (sem seed fixo de tenant)
-- Demo efêmera: /api/painel/demo/start
-- ============================================================================

-- Nenhuma inserção de tenant fixo. Mantido apenas para histórico de migrations.
SELECT 1;

-- Source: 009_harden_schedule_and_demo_links.sql
-- ============================================================================
-- Migração 009: Endurecimento de agenda (sem seed Barbearia do Zé)
-- ============================================================================

-- Índices úteis (idempotentes)
CREATE INDEX IF NOT EXISTS idx_appointments_tenant_start
  ON appointments (tenant_id, start_at);

CREATE INDEX IF NOT EXISTS idx_customers_tenant_phone
  ON customers (tenant_id, phone);

SELECT 1;

-- Source: 011_demo_ephemeral.sql
-- ============================================================================
-- Migração 011: Tenants de demo efêmeros + controle de abuso
-- ============================================================================

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS demo_expires_at TIMESTAMPTZ;

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS demo_created_ip VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_tenants_demo_expires
  ON tenants (demo_expires_at)
  WHERE is_demo = true;

CREATE INDEX IF NOT EXISTS idx_tenants_demo_ip
  ON tenants (demo_created_ip, created_at)
  WHERE is_demo = true;

-- Log leve de criação de demos (para rate limit persistente)
CREATE TABLE IF NOT EXISTS demo_creation_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ip VARCHAR(64) NOT NULL,
  tenant_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_demo_creation_log_ip_time
  ON demo_creation_log (ip, created_at DESC);

-- Source: 012_remove_legacy_barbearia_do_ze.sql
-- Remove tenant legado "barbearia-do-ze" e dados associados (FK CASCADE)
DELETE FROM tenants WHERE slug = 'barbearia-do-ze';

-- Source: 013_final_booking_integrity.sql
-- ============================================================================
-- Migração 013: BLINDAGEM FINAL DE CONCORRÊNCIA E INTEGRIDADE DA AGENDA
--
-- A proteção primária usa EXCLUDE USING GIST + btree_gist quando a extensão
-- estiver disponível. Em instalações PostgreSQL sem o pacote contrib,
-- usamos um trigger transacional com pg_advisory_xact_lock como fallback.
-- Os dois mecanismos protegem o banco, e não dependem apenas do Next.js.
-- ============================================================================

-- Tentar habilitar btree_gist sem tornar a extensão um requisito de instalação.
-- CREATE EXTENSION falha dentro de um bloco interno sem abortar a migration;
-- se a extensão não existir, o fallback por trigger será instalado abaixo.
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS btree_gist;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'btree_gist não disponível; usando proteção por advisory lock + trigger.';
  END;
END $$;

-- Holds expirados não devem continuar ocupando a agenda.
UPDATE appointments
   SET status = 'expired',
       hold_expires_at = NULL,
       updated_at = NOW()
 WHERE status = 'hold'
   AND hold_expires_at IS NOT NULL
   AND hold_expires_at <= NOW();

-- Dados estruturalmente inválidos devem impedir a migração.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM appointments WHERE start_at >= end_at) THEN
    RAISE EXCEPTION 'Existem appointments com start_at >= end_at. Corrija os dados antes da migração 013.';
  END IF;

  IF EXISTS (SELECT 1 FROM time_off WHERE start_at >= end_at) THEN
    RAISE EXCEPTION 'Existem time_off com start_at >= end_at. Corrija os dados antes da migração 013.';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM appointments a1
      JOIN appointments a2
        ON a1.id < a2.id
       AND a1.tenant_id = a2.tenant_id
       AND a1.professional_id = a2.professional_id
       AND a1.status IN ('hold', 'confirmed')
       AND a2.status IN ('hold', 'confirmed')
       AND tstzrange(a1.start_at, a1.end_at, '[)') &&
           tstzrange(a2.start_at, a2.end_at, '[)')
  ) THEN
    RAISE EXCEPTION 'Existem appointments ativos sobrepostos. Resolva os conflitos antes da migração 013.';
  END IF;
END $$;

ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS sem_sobreposicao;

-- Remove uma versão anterior do fallback, caso a migration esteja sendo
-- reaplicada em ambiente de desenvolvimento após rollback manual.
DROP TRIGGER IF EXISTS trg_appointments_prevent_overlap ON appointments;
DROP TRIGGER IF EXISTS trg_time_off_prevent_overlap ON time_off;
DROP FUNCTION IF EXISTS prevent_appointment_overlap();
DROP FUNCTION IF EXISTS prevent_time_off_overlap();

-- Checks estruturais que não dependem de extensões.
ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS appointments_valid_range;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_valid_range
  CHECK (start_at < end_at);

ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS appointments_hold_expiry_valid;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_hold_expiry_valid
  CHECK (status <> 'hold' OR hold_expires_at IS NOT NULL);

ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS appointments_idempotency_key_valid;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_idempotency_key_valid
  CHECK (
    idempotency_key IS NULL
    OR length(btrim(idempotency_key)) BETWEEN 8 AND 128
  );

ALTER TABLE time_off
  DROP CONSTRAINT IF EXISTS time_off_valid_range;
ALTER TABLE time_off
  ADD CONSTRAINT time_off_valid_range
  CHECK (start_at < end_at);

CREATE INDEX IF NOT EXISTS idx_appointments_active_professional
  ON appointments (tenant_id, professional_id, start_at, end_at)
  WHERE status IN ('hold', 'confirmed');

CREATE INDEX IF NOT EXISTS idx_appointments_idempotency
  ON appointments (tenant_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ============================================================================
-- Proteção estrutural contra sobreposição.
--
-- O trigger é sempre instalado. Isso garante a mesma regra mesmo sem
-- btree_gist e também permite ignorar holds expirados antes que uma eventual
-- constraint GIST seja avaliada.
-- ============================================================================

CREATE FUNCTION prevent_appointment_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
DECLARE
  conflict_id UUID;
  new_key TEXT;
  old_key TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    old_key := 'booking:' || OLD.tenant_id::text || ':' || OLD.professional_id::text;
    new_key := 'booking:' || NEW.tenant_id::text || ':' || NEW.professional_id::text;

    IF old_key < new_key THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(old_key, 0));
      IF old_key <> new_key THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0));
      END IF;
    ELSE
      PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0));
      IF old_key <> new_key THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(old_key, 0));
      END IF;
    END IF;
  ELSE
    new_key := 'booking:' || NEW.tenant_id::text || ':' || NEW.professional_id::text;
    PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0));
  END IF;

  -- Um hold vencido deixa de ser recurso da agenda antes de qualquer
  -- verificação/constraint de sobreposição.
  UPDATE appointments
     SET status = 'expired',
         hold_expires_at = NULL,
         updated_at = NOW()
   WHERE tenant_id = NEW.tenant_id
     AND professional_id = NEW.professional_id
     AND status = 'hold'
     AND hold_expires_at IS NOT NULL
     AND hold_expires_at <= NOW();

  IF NEW.status IN ('hold', 'confirmed') THEN
    -- time_off também é protegido no mesmo lock para não haver corrida entre
    -- criação de bloqueio e criação de agendamento.
    IF EXISTS (
      SELECT 1
        FROM time_off t
       WHERE t.tenant_id = NEW.tenant_id
         AND t.professional_id = NEW.professional_id
         AND t.start_at < NEW.end_at
         AND t.end_at > NEW.start_at
    ) THEN
      RAISE EXCEPTION 'O profissional está indisponível neste período.'
        USING ERRCODE = '23P01';
    END IF;

    SELECT a.id
      INTO conflict_id
      FROM appointments a
     WHERE a.tenant_id = NEW.tenant_id
       AND a.professional_id = NEW.professional_id
       AND a.id <> NEW.id
       AND a.status IN ('hold', 'confirmed')
       AND (a.status <> 'hold' OR a.hold_expires_at > NOW())
       AND a.during && NEW.during
     LIMIT 1;

    IF conflict_id IS NOT NULL THEN
      RAISE EXCEPTION 'Horário já ocupado para este profissional (appointment %).', conflict_id
        USING ERRCODE = '23P01';
    END IF;
  END IF;

  RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_appointments_prevent_overlap
  BEFORE INSERT OR UPDATE OF tenant_id, professional_id, start_at, end_at, status, hold_expires_at
  ON appointments
  FOR EACH ROW
  EXECUTE FUNCTION prevent_appointment_overlap();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
    ALTER TABLE appointments
      ADD CONSTRAINT sem_sobreposicao
      EXCLUDE USING gist (
        tenant_id WITH =,
        professional_id WITH =,
        during WITH &&
      )
      WHERE (status IN ('hold', 'confirmed'));

    RAISE NOTICE 'Proteção adicional: EXCLUDE USING GIST + btree_gist.';
  ELSE
    RAISE NOTICE 'btree_gist não disponível; proteção por advisory lock + trigger permanece como fonte estrutural de verdade.';
  END IF;
END $$;

-- Impede criar/alterar uma folga sobre um agendamento ativo e impede que um
-- agendamento ativo seja criado sobre uma folga. A mesma chave de advisory
-- lock é usada nos dois sentidos, evitando corrida entre essas operações.
CREATE FUNCTION prevent_time_off_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
DECLARE
  conflict_id UUID;
  key TEXT;
BEGIN
  key := 'booking:' || NEW.tenant_id::text || ':' || NEW.professional_id::text;
  PERFORM pg_advisory_xact_lock(hashtextextended(key, 0));

  IF EXISTS (
    SELECT 1
      FROM appointments a
     WHERE a.tenant_id = NEW.tenant_id
       AND a.professional_id = NEW.professional_id
       AND a.status IN ('hold', 'confirmed')
       AND (a.status <> 'hold' OR a.hold_expires_at > NOW())
       AND a.during && tstzrange(NEW.start_at, NEW.end_at, '[)')
  ) THEN
    SELECT a.id INTO conflict_id
      FROM appointments a
     WHERE a.tenant_id = NEW.tenant_id
       AND a.professional_id = NEW.professional_id
       AND a.status IN ('hold', 'confirmed')
       AND (a.status <> 'hold' OR a.hold_expires_at > NOW())
       AND a.during && tstzrange(NEW.start_at, NEW.end_at, '[)')
     LIMIT 1;

    RAISE EXCEPTION 'Não é possível bloquear este período: existe appointment ativo (%).', conflict_id
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$fn$;

CREATE TRIGGER trg_time_off_prevent_overlap
  BEFORE INSERT OR UPDATE OF tenant_id, professional_id, start_at, end_at
  ON time_off
  FOR EACH ROW
  EXECUTE FUNCTION prevent_time_off_overlap();

-- Source: 014_require_booking_exclusion.sql
-- ============================================================================
-- Migração 014: GARANTIA ESTRUTURAL DEFINITIVA DE NÃO SOBREPOSIÇÃO
--
-- A migração 013 manteve um fallback por trigger para instalações sem
-- btree_gist. O stress test real demonstrou que esse fallback não é uma
-- garantia estrutural suficiente em READ COMMITTED, por causa do snapshot da
-- instrução que disparou o trigger.
--
-- A fonte de verdade para impedir double-booking concorrente é a EXCLUDE
-- constraint sobre (tenant, professional, time range), suportada por
-- btree_gist para UUID.
-- ============================================================================

DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS btree_gist;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION
      'A extensão btree_gist é obrigatória para a integridade da agenda. Instale o pacote PostgreSQL contrib no servidor e execute novamente esta migration. Detalhe: %',
      SQLERRM
      USING ERRCODE = '0A000';
  END;
END $$;

-- Remove a constraint antiga caso exista, permitindo que esta migration seja
-- aplicada após versões de desenvolvimento que criaram a constraint parcial.
ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS sem_sobreposicao;

ALTER TABLE appointments
  ADD CONSTRAINT sem_sobreposicao
  EXCLUDE USING gist (
    tenant_id WITH =,
    professional_id WITH =,
    during WITH &&
  )
  WHERE (status IN ('hold', 'confirmed'));

COMMENT ON CONSTRAINT sem_sobreposicao ON appointments IS
  'Impede double-booking concorrente para o mesmo tenant/profissional. Fonte estrutural de verdade da agenda.';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'appointments'::regclass
       AND conname = 'sem_sobreposicao'
       AND contype = 'x'
  ) THEN
    RAISE EXCEPTION 'A constraint estrutural sem_sobreposicao não foi criada.';
  END IF;
END $$;

-- Source: 015_prevent_hold_griefing.sql
-- Proteções contra abuso do hold público. O actor é anônimo e assinado pela
-- aplicação; o IP nunca é persistido em texto puro (somente HMAC no limite).

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS hold_actor_id VARCHAR(96);

CREATE INDEX IF NOT EXISTS idx_appointments_active_hold_actor
  ON appointments (tenant_id, hold_actor_id, hold_expires_at)
  WHERE status = 'hold' AND hold_actor_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS booking_rate_limits (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject VARCHAR(160) NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, subject)
);

-- A regra também fica no banco para que chamadas diretas à API ou múltiplas
-- instâncias não consigam criar mais de um hold ativo por visitante.
CREATE OR REPLACE FUNCTION enforce_one_active_hold_per_actor()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
DECLARE
  active_holds INTEGER;
  lock_key TEXT;
BEGIN
  IF NEW.status <> 'hold' OR NEW.hold_actor_id IS NULL OR NEW.hold_expires_at <= NOW() THEN
    RETURN NEW;
  END IF;

  lock_key := 'hold-actor:' || NEW.tenant_id::text || ':' || NEW.hold_actor_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(lock_key, 0));

  UPDATE appointments
     SET status = 'expired', hold_expires_at = NULL, updated_at = NOW()
   WHERE tenant_id = NEW.tenant_id
     AND hold_actor_id = NEW.hold_actor_id
     AND status = 'hold'
     AND hold_expires_at <= NOW();

  SELECT COUNT(*) INTO active_holds
    FROM appointments
   WHERE tenant_id = NEW.tenant_id
     AND hold_actor_id = NEW.hold_actor_id
     AND status = 'hold'
     AND hold_expires_at > NOW()
     AND id <> NEW.id;

  IF active_holds >= 1 THEN
    RAISE EXCEPTION 'Este visitante já possui um horário temporariamente reservado.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_appointments_limit_active_holds_per_actor ON appointments;
CREATE TRIGGER trg_appointments_limit_active_holds_per_actor
  BEFORE INSERT OR UPDATE OF status, hold_expires_at, hold_actor_id
  ON appointments
  FOR EACH ROW
  EXECUTE FUNCTION enforce_one_active_hold_per_actor();

-- Source: 016_harden_authentication.sql
-- ============================================================================
-- Migração 016: endurecimento de autenticação
--
-- Objetivos:
-- 1) armazenar apenas hashes bcrypt das senhas;
-- 2) impedir e-mails duplicados entre estabelecimentos, pois o login usa e-mail;
-- 3) permitir revogação de sessões e encerramento de dispositivos;
-- 4) permitir desativação imediata de um usuário sem apagar histórico.
-- ============================================================================

ALTER TABLE tenant_members
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE tenant_members
  ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE tenant_members
  ADD COLUMN IF NOT EXISTS last_login_ip VARCHAR(64);
ALTER TABLE tenant_members
  ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(30);

-- O login é global por e-mail. Se houver duplicidade histórica, a migração
-- falha deliberadamente para que o administrador resolva a ambiguidade antes
-- de ativar a autenticação endurecida.
DO $$
DECLARE duplicate_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO duplicate_count
    FROM (
      SELECT LOWER(email) AS normalized_email
        FROM tenant_members
       GROUP BY LOWER(email)
      HAVING COUNT(*) > 1
    ) duplicates;

  IF duplicate_count > 0 THEN
    RAISE EXCEPTION
      'Migração 016 abortada: existem % e-mails duplicados entre tenant_members. Resolva-os antes de ativar o login global por e-mail.',
      duplicate_count;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_members_email_lower
  ON tenant_members (LOWER(email));

-- A versão anterior podia gravar placeholders. Nunca transformamos um placeholder
-- em uma senha válida; essas contas precisam passar por reset de senha.
-- Mantemos o registro para preservar o tenant e o histórico.

CREATE TABLE IF NOT EXISTS auth_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id UUID NOT NULL REFERENCES tenant_members(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ,
    ip_address VARCHAR(64),
    user_agent TEXT,
    CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_auth_sessions_member_active
  ON auth_sessions(member_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_tenant_active
  ON auth_sessions(tenant_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_auth_sessions_expiration
  ON auth_sessions(expires_at);

-- Remove sessões expiradas/revogadas antigas sem depender de cron externo.
DELETE FROM auth_sessions
 WHERE expires_at < now()
    OR revoked_at IS NOT NULL;


CREATE TABLE IF NOT EXISTS auth_rate_limits (
    key_hash CHAR(64) PRIMARY KEY,
    window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_updated_at
  ON auth_rate_limits(updated_at);

DELETE FROM auth_rate_limits
 WHERE updated_at < now() - interval '24 hours';

-- Source: 017_auth_integrity.sql
-- Migração 017: integridade final de autenticação
-- Converte placeholders legados em hashes bcrypt não utilizáveis pelo usuário
-- e impede que novos valores que não sejam bcrypt sejam gravados.

UPDATE tenant_members
   SET password_hash = '$2b$12$T5P.Xn8lnk20b8NNWSldn.2uaKd9rsd7HS6Lqy0kSBStoTHGmRaq6'
 WHERE password_hash IN ('$2b$10$demo', '$2a$10$abcdefghijklmnopqrstuv');

ALTER TABLE tenant_members
  DROP CONSTRAINT IF EXISTS tenant_members_password_hash_bcrypt_chk;

ALTER TABLE tenant_members
  ADD CONSTRAINT tenant_members_password_hash_bcrypt_chk
  CHECK (password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$');

CREATE INDEX IF NOT EXISTS idx_auth_sessions_member_last_seen
  ON auth_sessions(member_id, last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_window
  ON auth_rate_limits(window_started_at);

-- Source: 018_security_and_booking_hardening.sql
-- Migração 018: endurecimento de tokens, integridade e performance
-- Esta migration é compatível com instalações já existentes.

ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS cancel_token_expires_at TIMESTAMPTZ
  NOT NULL DEFAULT (NOW() + INTERVAL '180 days');

CREATE INDEX IF NOT EXISTS idx_appointments_manage_token
  ON appointments (tenant_id, cancel_token, cancel_token_expires_at);

-- Garante que relacionamentos tenant-scoped não possam cruzar estabelecimentos
-- mesmo que uma consulta futura esqueça de filtrar tenant_id.
CREATE UNIQUE INDEX IF NOT EXISTS uq_professionals_tenant_id
  ON professionals (tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_services_tenant_id
  ON services (tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_tenant_id
  ON customers (tenant_id, id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tenant_members_tenant_id
  ON tenant_members (tenant_id, id);

CREATE INDEX IF NOT EXISTS idx_appointments_tenant_start
  ON appointments (tenant_id, start_at);

CREATE INDEX IF NOT EXISTS idx_customers_tenant_name
  ON customers (tenant_id, name);

-- Limpeza de eventos muito antigos pode ser feita pelo operador, mas o índice
-- abaixo mantém a idempotência do webhook eficiente.
CREATE INDEX IF NOT EXISTS idx_billing_events_tenant_processed
  ON billing_events (tenant_id, processed_at DESC);

-- Source: 019_tenant_scoped_foreign_keys.sql
-- Migração 019: FKs tenant-scoped para defesa em profundidade.
-- A aplicação continua filtrando tenant_id; o banco passa a impedir referências
-- cruzadas mesmo se uma consulta futura cometer um erro de isolamento.

CREATE UNIQUE INDEX IF NOT EXISTS uq_appointments_tenant_id
  ON appointments (tenant_id, id);

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'professional_services'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='professional_services'::regclass AND attname='professional_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE professional_services DROP CONSTRAINT %I', c.conname);
  END LOOP;

  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'professional_services'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='professional_services'::regclass AND attname='service_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE professional_services DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE professional_services
  ADD CONSTRAINT professional_services_professional_tenant_fk
  FOREIGN KEY (tenant_id, professional_id)
  REFERENCES professionals (tenant_id, id)
  ON DELETE CASCADE;

ALTER TABLE professional_services
  ADD CONSTRAINT professional_services_service_tenant_fk
  FOREIGN KEY (tenant_id, service_id)
  REFERENCES services (tenant_id, id)
  ON DELETE CASCADE;


DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'availability_rules'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='availability_rules'::regclass AND attname='professional_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE availability_rules DROP CONSTRAINT %I', c.conname);
  END LOOP;

  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'time_off'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='time_off'::regclass AND attname='professional_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE time_off DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE availability_rules
  ADD CONSTRAINT availability_rules_professional_tenant_fk
  FOREIGN KEY (tenant_id, professional_id)
  REFERENCES professionals (tenant_id, id)
  ON DELETE CASCADE;

ALTER TABLE time_off
  ADD CONSTRAINT time_off_professional_tenant_fk
  FOREIGN KEY (tenant_id, professional_id)
  REFERENCES professionals (tenant_id, id)
  ON DELETE CASCADE;


DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'appointments'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='appointments'::regclass AND attname='professional_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE appointments DROP CONSTRAINT %I', c.conname);
  END LOOP;

  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'appointments'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='appointments'::regclass AND attname='service_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE appointments DROP CONSTRAINT %I', c.conname);
  END LOOP;

  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'appointments'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='appointments'::regclass AND attname='customer_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE appointments DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE appointments
  ADD CONSTRAINT appointments_professional_tenant_fk
  FOREIGN KEY (tenant_id, professional_id)
  REFERENCES professionals (tenant_id, id)
  ON DELETE RESTRICT;

ALTER TABLE appointments
  ADD CONSTRAINT appointments_service_tenant_fk
  FOREIGN KEY (tenant_id, service_id)
  REFERENCES services (tenant_id, id)
  ON DELETE RESTRICT;

ALTER TABLE appointments
  ADD CONSTRAINT appointments_customer_tenant_fk
  FOREIGN KEY (tenant_id, customer_id)
  REFERENCES customers (tenant_id, id)
  ON DELETE RESTRICT;


DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'professionals'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='professionals'::regclass AND attname='user_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE professionals DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE professionals
  ADD CONSTRAINT professionals_user_tenant_fk
  FOREIGN KEY (tenant_id, user_id)
  REFERENCES tenant_members (tenant_id, id)
  ON DELETE SET NULL (user_id);

-- Notificações não podem apontar para um agendamento de outro tenant.
DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'notifications'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='notifications'::regclass AND attname='appointment_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE notifications DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE notifications
  ADD CONSTRAINT notifications_appointment_tenant_fk
  FOREIGN KEY (tenant_id, appointment_id)
  REFERENCES appointments (tenant_id, id)
  ON DELETE SET NULL (appointment_id);

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'auth_sessions'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='auth_sessions'::regclass AND attname='member_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE auth_sessions DROP CONSTRAINT %I', c.conname);
  END LOOP;

  FOR c IN
    SELECT conname
      FROM pg_constraint
     WHERE conrelid = 'auth_sessions'::regclass
       AND contype = 'f'
       AND conkey = ARRAY[
         (SELECT attnum FROM pg_attribute WHERE attrelid='auth_sessions'::regclass AND attname='tenant_id')
       ]::smallint[]
  LOOP
    EXECUTE format('ALTER TABLE auth_sessions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE auth_sessions
  ADD CONSTRAINT auth_sessions_member_tenant_fk
  FOREIGN KEY (tenant_id, member_id)
  REFERENCES tenant_members (tenant_id, id)
  ON DELETE CASCADE;

-- Impede dados históricos inválidos antes de concluir a migration.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM professional_services ps
     LEFT JOIN professionals p ON p.id = ps.professional_id AND p.tenant_id = ps.tenant_id
    WHERE p.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Existem professional_services com profissional de outro tenant.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM appointments a
     LEFT JOIN professionals p ON p.id = a.professional_id AND p.tenant_id = a.tenant_id
    WHERE p.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Existem appointments com profissional de outro tenant.';
  END IF;
END $$;

-- Source: 020_api_rate_limiting.sql
-- 020_api_rate_limiting.sql
-- Rate limiting compartilhado entre instâncias. Chave armazenada como SHA-256.
CREATE TABLE IF NOT EXISTS api_rate_limits (
  key_hash CHAR(64) PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL,
  request_count INTEGER NOT NULL CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_api_rate_limits_updated_at
  ON api_rate_limits(updated_at);

-- Source: 021_database_integrity_hardening.sql
-- ============================================================================
-- Migração 021: Integridade de dados e índices de agenda
-- ============================================================================

DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS btree_gist;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION
      'btree_gist é obrigatória para os índices GiST de integridade da agenda: %',
      SQLERRM
      USING ERRCODE = '0A000';
  END;
END $$;

-- Regras de domínio que antes dependiam apenas da aplicação.
ALTER TABLE tenants
  DROP CONSTRAINT IF EXISTS tenants_lead_window_valid;
ALTER TABLE tenants
  ADD CONSTRAINT tenants_lead_window_valid
  CHECK (min_lead_hours >= 0 AND max_lead_days >= 1);

ALTER TABLE services
  DROP CONSTRAINT IF EXISTS services_buffer_valid;
ALTER TABLE services
  ADD CONSTRAINT services_buffer_valid
  CHECK (
    buffer_before_minutes >= 0
    AND buffer_after_minutes >= 0
    AND buffer_before_minutes <= 480
    AND buffer_after_minutes <= 480
  );

ALTER TABLE professional_services
  DROP CONSTRAINT IF EXISTS professional_services_overrides_valid;
ALTER TABLE professional_services
  ADD CONSTRAINT professional_services_overrides_valid
  CHECK (
    (custom_duration_minutes IS NULL OR
      (custom_duration_minutes >= 5 AND custom_duration_minutes <= 480 AND custom_duration_minutes % 5 = 0))
    AND
    (custom_price_cents IS NULL OR custom_price_cents >= 0)
  );

ALTER TABLE availability_rules
  DROP CONSTRAINT IF EXISTS availability_rules_valid_range;
ALTER TABLE availability_rules
  ADD CONSTRAINT availability_rules_valid_range
  CHECK (start_time < end_time);

ALTER TABLE availability_rules
  DROP CONSTRAINT IF EXISTS availability_rules_break_valid;
ALTER TABLE availability_rules
  ADD CONSTRAINT availability_rules_break_valid
  CHECK (
    (break_start_time IS NULL AND break_end_time IS NULL)
    OR (
      break_start_time IS NOT NULL
      AND break_end_time IS NOT NULL
      AND break_start_time < break_end_time
      AND break_start_time >= start_time
      AND break_end_time <= end_time
    )
  );

ALTER TABLE appointments
  DROP CONSTRAINT IF EXISTS appointments_snapshot_valid;
ALTER TABLE appointments
  ADD CONSTRAINT appointments_snapshot_valid
  CHECK (
    duration_minutes > 0
    AND duration_minutes <= 480
    AND price_cents >= 0
    AND service_version >= 1
  );

-- O trigger de time_off consulta sobreposição frequentemente. O GiST evita
-- scans desnecessários sobre toda a agenda/bloqueios.
CREATE INDEX IF NOT EXISTS idx_time_off_overlap_gist
  ON time_off
  USING gist (
    tenant_id,
    professional_id,
    tstzrange(start_at, end_at, '[)')
  );

-- Consultas de disponibilidade usam tenant + profissional + faixa temporal.
CREATE INDEX IF NOT EXISTS idx_appointments_active_range_gist
  ON appointments
  USING gist (
    tenant_id,
    professional_id,
    during
  )
  WHERE status IN ('hold', 'confirmed');

-- Limita o crescimento de índices e acelera lookup do vínculo completo.
CREATE INDEX IF NOT EXISTS idx_professional_services_lookup
  ON professional_services (tenant_id, professional_id, service_id);

COMMENT ON INDEX idx_time_off_overlap_gist IS
  'Acelera detecção de bloqueios de agenda sobrepostos por profissional.';

-- Source: 022_email_verification_and_password_reset.sql
-- ============================================================================
-- Migração 022: confirmação de e-mail e recuperação de senha
-- ============================================================================

-- Contas existentes são consideradas verificadas para não bloquear usuários
-- já cadastrados antes da implantação desta funcionalidade.
ALTER TABLE tenant_members
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE tenant_members
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

UPDATE tenant_members
   SET email_verified_at = COALESCE(email_verified_at, created_at)
 WHERE email_verified = true
   AND email_verified_at IS NULL;

CREATE TABLE IF NOT EXISTS email_verification_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id UUID NOT NULL REFERENCES tenant_members(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_email_verification_member
  ON email_verification_tokens(member_id, expires_at DESC)
  WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id UUID NOT NULL REFERENCES tenant_members(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_member
  ON password_reset_tokens(member_id, expires_at DESC)
  WHERE used_at IS NULL;

-- Remove tokens antigos/expirados sem depender de um cron externo.
DELETE FROM email_verification_tokens WHERE expires_at <= NOW() OR used_at IS NOT NULL;
DELETE FROM password_reset_tokens WHERE expires_at <= NOW() OR used_at IS NOT NULL;

-- Source: 023_whatsapp_scheduling.sql
-- 023_whatsapp_scheduling.sql
-- Evolution API v2.3.7 integration + plan quotas + reminder/message state.

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_plan_check;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS subscription_started_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp_instance_name VARCHAR(80);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp_instance_token_ciphertext TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp_status VARCHAR(24) NOT NULL DEFAULT 'DESCONECTADO';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp_phone VARCHAR(30);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp_last_error TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp_connected_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS whatsapp_status_updated_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS reminder_hours INTEGER NOT NULL DEFAULT 2 CHECK (reminder_hours IN (1,2));
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS cycle_started_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS cycle_ends_at TIMESTAMPTZ;

UPDATE tenants SET plan = CASE plan WHEN 'solo' THEN 'basico' WHEN 'equipe' THEN 'medio' WHEN 'negocio' THEN 'maior' ELSE plan END;
UPDATE tenants SET subscription_started_at = COALESCE(subscription_started_at, created_at);
UPDATE tenants SET cycle_started_at = COALESCE(cycle_started_at, COALESCE(subscription_started_at, created_at));
UPDATE tenants SET cycle_ends_at = COALESCE(cycle_ends_at, COALESCE(subscription_started_at, created_at) + INTERVAL '1 month');
ALTER TABLE tenants ADD CONSTRAINT tenants_plan_check CHECK (plan IN ('basico','medio','maior'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_whatsapp_instance ON tenants(whatsapp_instance_name) WHERE whatsapp_instance_name IS NOT NULL;

CREATE TABLE IF NOT EXISTS whatsapp_plans (
  code VARCHAR(20) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  monthly_message_limit INTEGER NOT NULL CHECK (monthly_message_limit >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO whatsapp_plans(code,name,monthly_message_limit) VALUES
 ('basico','Básico',300),
 ('medio','Médio',1000),
 ('maior','Maior',3000)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS whatsapp_message_cycles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_code VARCHAR(20) NOT NULL REFERENCES whatsapp_plans(code),
  cycle_started_at TIMESTAMPTZ NOT NULL,
  cycle_ends_at TIMESTAMPTZ NOT NULL,
  used_messages INTEGER NOT NULL DEFAULT 0 CHECK (used_messages >= 0),
  reserved_messages INTEGER NOT NULL DEFAULT 0 CHECK (reserved_messages >= 0),
  limit_messages INTEGER NOT NULL CHECK (limit_messages >= 0),
  warning_80_sent_at TIMESTAMPTZ,
  warning_100_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(tenant_id, cycle_started_at)
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_cycles_tenant_end ON whatsapp_message_cycles(tenant_id, cycle_ends_at DESC);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  direction VARCHAR(10) NOT NULL CHECK(direction IN ('OUT','IN')),
  message_type VARCHAR(30) NOT NULL,
  template VARCHAR(40),
  recipient VARCHAR(40),
  content TEXT,
  provider_message_id VARCHAR(120),
  status VARCHAR(30) NOT NULL,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_tenant_created ON whatsapp_messages(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_appointment ON whatsapp_messages(appointment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_inbound ON whatsapp_messages(tenant_id, direction, recipient, created_at DESC);

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_due_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_lock_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS last_reminder_status VARCHAR(30);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_response_status VARCHAR(20);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS whatsapp_confirmation_sent BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS whatsapp_confirmation_sent_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS whatsapp_confirmation_lock_at TIMESTAMPTZ;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS whatsapp_last_error TEXT;

CREATE INDEX IF NOT EXISTS idx_appointments_reminders
 ON appointments(status,start_at,reminder_sent,reminder_lock_at);

-- Source: 024_plans_billing.sql
-- 024_plans_billing.sql
-- Renomeia os planos para Essencial / Profissional / Equipe e adiciona o estado
-- necessário para upgrade, downgrade, ciclo de cobrança e tolerância de atraso.

-- 1) Novos códigos de plano (mantém os mesmos limites de WhatsApp já praticados).
INSERT INTO whatsapp_plans(code,name,monthly_message_limit) VALUES
  ('essencial','Essencial',300),
  ('profissional','Profissional',1000),
  ('equipe','Equipe',3000)
ON CONFLICT (code) DO UPDATE
  SET name = EXCLUDED.name,
      monthly_message_limit = EXCLUDED.monthly_message_limit,
      updated_at = now();

-- 2) Migra ciclos e tenants dos códigos antigos para os novos.
UPDATE whatsapp_message_cycles
   SET plan_code = CASE plan_code
         WHEN 'basico' THEN 'essencial'
         WHEN 'medio'  THEN 'profissional'
         WHEN 'maior'  THEN 'equipe'
         ELSE plan_code END
 WHERE plan_code IN ('basico','medio','maior');

ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_plan_check;
UPDATE tenants
   SET plan = CASE plan
         WHEN 'basico' THEN 'essencial'
         WHEN 'medio'  THEN 'profissional'
         WHEN 'maior'  THEN 'equipe'
         ELSE plan END
 WHERE plan IN ('basico','medio','maior');
ALTER TABLE tenants ALTER COLUMN plan SET DEFAULT 'essencial';
ALTER TABLE tenants ADD CONSTRAINT tenants_plan_check
  CHECK (plan IN ('essencial','profissional','equipe'));

DELETE FROM whatsapp_plans WHERE code IN ('basico','medio','maior');

-- 3) Estado de cobrança.
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS billing_type VARCHAR(12)
  CHECK (billing_type IS NULL OR billing_type IN ('PIX','BOLETO','CREDIT_CARD'));
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS current_period_start TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS past_due_since TIMESTAMPTZ;
-- Até quando a mensalidade já está paga (pode estar à frente do período corrente se paga antes do vencimento).
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS paid_until TIMESTAMPTZ;

-- 4) Mudança de plano pendente (no máximo uma por estabelecimento).
--    upgrade   -> aguardando o pagamento da diferença proporcional (pending_plan_payment_id)
--    downgrade -> agendado para pending_plan_effective_at (fim do período já pago)
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pending_plan VARCHAR(20)
  CHECK (pending_plan IS NULL OR pending_plan IN ('essencial','profissional','equipe'));
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pending_plan_kind VARCHAR(10)
  CHECK (pending_plan_kind IS NULL OR pending_plan_kind IN ('upgrade','downgrade'));
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pending_plan_effective_at TIMESTAMPTZ;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pending_plan_payment_id VARCHAR(100);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pending_plan_amount_cents INTEGER;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pending_plan_invoice_url TEXT;
ALTER TABLE tenants ADD CONSTRAINT tenants_pending_plan_consistent CHECK (
  (pending_plan IS NULL AND pending_plan_kind IS NULL)
  OR (pending_plan IS NOT NULL AND pending_plan_kind IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_tenants_pending_plan
  ON tenants(pending_plan_effective_at) WHERE pending_plan IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tenants_past_due
  ON tenants(past_due_since) WHERE subscription_status = 'past_due';

-- Source: 025_whatsapp_automations_and_subscription_cancel.sql
-- 025_whatsapp_automations_and_subscription_cancel.sql
-- Automação de lembrete pré-agendamento, reengajamento por último atendimento
-- e cancelamento de assinatura no fim do período pago.

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS subscription_cancel_at_period_end BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS subscription_cancel_requested_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_tenants_subscription_cancel
  ON tenants(current_period_end)
  WHERE subscription_cancel_at_period_end = true;

-- Configuração por estabelecimento para a automação de reengajamento.
CREATE TABLE IF NOT EXISTS whatsapp_reengagement_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT true,
  inactive_days INTEGER NOT NULL DEFAULT 30 CHECK (inactive_days BETWEEN 7 AND 180),
  cooldown_days INTEGER NOT NULL DEFAULT 30 CHECK (cooldown_days BETWEEN 7 AND 180),
  message_template TEXT NOT NULL DEFAULT 'Olá {{nome}}! 😊 Já faz {{dias}} dias desde seu último {{servico}} na *{{estabelecimento}}*.\n\nGostaria de agendar novamente?\n{{link}}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO whatsapp_reengagement_settings (tenant_id, enabled)
SELECT id, true FROM tenants
ON CONFLICT (tenant_id) DO NOTHING;

-- Evita que o mesmo cliente/serviço receba a mesma campanha repetidamente.
CREATE TABLE IF NOT EXISTS whatsapp_reengagement_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  last_appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  sent_at TIMESTAMPTZ,
  status VARCHAR(24) NOT NULL DEFAULT 'QUEUED'
    CHECK (status IN ('QUEUED','SENT','FAILED','SKIPPED','BLOCKED')),
  recipient VARCHAR(40),
  content TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_whatsapp_reengagement_event
  ON whatsapp_reengagement_events(tenant_id, customer_id, service_id, last_appointment_id);

CREATE INDEX IF NOT EXISTS idx_whatsapp_reengagement_customers
  ON whatsapp_reengagement_events(tenant_id, customer_id, sent_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_reengagement_scan
  ON appointments(tenant_id, customer_id, service_id, start_at DESC)
  WHERE status = 'completed';

-- Agenda manual também precisa entrar no ciclo de lembrete.
-- A coluna já existe desde 023; este UPDATE corrige registros futuros que tenham
-- sido criados sem due_at por versões anteriores.
UPDATE appointments a
SET reminder_due_at = a.start_at -
  (GREATEST(1, LEAST(2, COALESCE(t.reminder_hours, 2))) * INTERVAL '1 hour')
FROM tenants t
WHERE t.id = a.tenant_id
  AND a.status = 'confirmed'
  AND a.reminder_due_at IS NULL
  AND a.start_at > NOW();

-- Source: 026_public_branding_plan_features.sql
-- 026_public_branding_plan_features.sql
-- Personalização da página pública por plano.
--
-- Essencial:
--   - identidade padrão FolhaAgenda
--   - sem logo personalizada
--   - sem troca de paleta
--   - nome exibido publicamente acompanha o nome do estabelecimento
--
-- Profissional / Equipe:
--   - logo personalizada
--   - nome público personalizado
--   - escolha entre paletas pré-definidas (sem HEX livre)

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS subscription_canceled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS public_display_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS public_logo_webp BYTEA,
  ADD COLUMN IF NOT EXISTS public_logo_size_bytes INTEGER,
  ADD COLUMN IF NOT EXISTS public_logo_updated_at TIMESTAMPTZ;

ALTER TABLE tenants
  DROP CONSTRAINT IF EXISTS tenants_public_logo_size_check;

ALTER TABLE tenants
  ADD CONSTRAINT tenants_public_logo_size_check
  CHECK (
    public_logo_size_bytes IS NULL
    OR (public_logo_size_bytes > 0 AND public_logo_size_bytes <= 200000)
  );

CREATE INDEX IF NOT EXISTS idx_tenants_public_logo_updated
  ON tenants(id, public_logo_updated_at)
  WHERE public_logo_webp IS NOT NULL;

-- Legados ficam no tema padrão para evitar que o Essencial mantenha uma
-- personalização antiga depois da atualização de planos.
UPDATE tenants
   SET primary_color = '#71e587',
       theme_preset = 'default-green'
 WHERE plan = 'essencial';

-- Nome público vazio continua usando automaticamente tenants.name.

-- Remove configurações legadas de HEX livre. A partir desta versão somente
-- as seis paletas oficiais podem ser utilizadas.
UPDATE tenants
   SET primary_color = CASE theme_preset
     WHEN 'ocean-blue' THEN '#38bdf8'
     WHEN 'gold-luxury' THEN '#fbbf24'
     WHEN 'rose-beauty' THEN '#f472b6'
     WHEN 'purple-studio' THEN '#a855f7'
     WHEN 'emerald-pro' THEN '#10b981'
     ELSE '#71e587'
   END,
       theme_preset = CASE
         WHEN theme_preset IN ('default-green','ocean-blue','gold-luxury','rose-beauty','purple-studio','emerald-pro')
           THEN theme_preset
         ELSE 'default-green'
       END;

UPDATE tenants SET suspended_at = COALESCE(suspended_at, past_due_since) WHERE subscription_status = 'suspended';

-- Source: 027_tenant_slug_history.sql
-- Migração 027: Histórico de slugs e URLs públicas permanentes
-- Profissional/Equipe podem alterar o slug sem invalidar links antigos.
-- O UUID do tenant continua sendo o identificador interno estável.

CREATE TABLE IF NOT EXISTS tenant_slug_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    slug VARCHAR(50) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_slug_history_slug UNIQUE (slug)
);

CREATE INDEX IF NOT EXISTS idx_tenant_slug_history_tenant
    ON tenant_slug_history(tenant_id);

-- Impede que um slug histórico seja reutilizado como slug atual de outro tenant.
CREATE OR REPLACE FUNCTION prevent_tenant_slug_conflict_with_history()
RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM tenant_slug_history
         WHERE slug = NEW.slug
           AND tenant_id <> NEW.id
    ) THEN
        RAISE EXCEPTION 'Slug já pertence ao histórico de outro estabelecimento: %', NEW.slug
            USING ERRCODE = '23505';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tenant_slug_conflict_with_history ON tenants;

CREATE TRIGGER trg_tenant_slug_conflict_with_history
BEFORE INSERT OR UPDATE OF slug ON tenants
FOR EACH ROW
EXECUTE FUNCTION prevent_tenant_slug_conflict_with_history();

-- Também impede registrar no histórico um slug que esteja atualmente em uso por outro tenant.
CREATE OR REPLACE FUNCTION prevent_tenant_history_conflict_with_current()
RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM tenants
         WHERE slug = NEW.slug
           AND id <> NEW.tenant_id
    ) THEN
        RAISE EXCEPTION 'Slug já está em uso por outro estabelecimento: %', NEW.slug
            USING ERRCODE = '23505';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tenant_history_conflict_with_current ON tenant_slug_history;

CREATE TRIGGER trg_tenant_history_conflict_with_current
BEFORE INSERT OR UPDATE OF slug ON tenant_slug_history
FOR EACH ROW
EXECUTE FUNCTION prevent_tenant_history_conflict_with_current();

-- Source: 028_legal_acceptances.sql
-- Migração 028: aceite de Termos de Uso e Política de Privacidade
-- Mantém evidência mínima da versão jurídica aceita no cadastro.
CREATE TABLE IF NOT EXISTS legal_acceptances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id UUID NOT NULL REFERENCES tenant_members(id) ON DELETE CASCADE,
    terms_version VARCHAR(20) NOT NULL,
    privacy_version VARCHAR(20) NOT NULL,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ip_hash VARCHAR(64),
    user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_legal_acceptances_member
    ON legal_acceptances(member_id, accepted_at DESC);

CREATE INDEX IF NOT EXISTS idx_legal_acceptances_versions
    ON legal_acceptances(terms_version, privacy_version);

-- Source: 029_billing_access_hardening.sql
-- 029_billing_access_hardening.sql
-- Centraliza o bloqueio financeiro e desativa marketing por WhatsApp por padrão.

ALTER TABLE whatsapp_reengagement_settings
  ALTER COLUMN enabled SET DEFAULT false;

UPDATE whatsapp_reengagement_settings
   SET enabled = false,
       updated_at = NOW();

CREATE TABLE IF NOT EXISTS billing_lifecycle_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  notification_key VARCHAR(100) NOT NULL,
  notification_type VARCHAR(50) NOT NULL,
  reference_at TIMESTAMPTZ NOT NULL,
  recipient VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'QUEUED'
    CHECK (status IN ('QUEUED','SENT','FAILED','SKIPPED')),
  sent_at TIMESTAMPTZ,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, notification_key)
);

CREATE INDEX IF NOT EXISTS idx_billing_lifecycle_scan
  ON billing_lifecycle_notifications(status, reference_at);

CREATE INDEX IF NOT EXISTS idx_tenants_asaas_subscription
  ON tenants(asaas_subscription_id)
  WHERE asaas_subscription_id IS NOT NULL;

-- Source: 030_billing_profile_and_checkout.sql
-- 030_billing_profile_and_checkout.sql
-- Dados mínimos para identificar o pagador no Asaas e acompanhar checkouts hospedados.

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS billing_cpf_cnpj VARCHAR(14),
  ADD COLUMN IF NOT EXISTS asaas_checkout_id VARCHAR(100);

ALTER TABLE tenants
  DROP CONSTRAINT IF EXISTS tenants_billing_cpf_cnpj_check;

ALTER TABLE tenants
  ADD CONSTRAINT tenants_billing_cpf_cnpj_check
  CHECK (
    billing_cpf_cnpj IS NULL
    OR billing_cpf_cnpj ~ '^[0-9]{11}([0-9]{3})?$'
  );

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenants_asaas_checkout
  ON tenants(asaas_checkout_id)
  WHERE asaas_checkout_id IS NOT NULL;

-- Source: 031_billing_cycles_settings_professional_media.sql
-- 031: ciclos mensal/anual, configurações por plano e mídia de profissionais.
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS billing_cycle VARCHAR(10) NOT NULL DEFAULT 'MONTHLY'
    CHECK (billing_cycle IN ('MONTHLY','YEARLY'));

CREATE TABLE IF NOT EXISTS tenant_settings (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  online_booking_enabled BOOLEAN NOT NULL DEFAULT true,
  show_prices_publicly BOOLEAN NOT NULL DEFAULT true,
  show_professional_bios BOOLEAN NOT NULL DEFAULT true,
  allow_customer_cancellation BOOLEAN NOT NULL DEFAULT true,
  allow_customer_reschedule BOOLEAN NOT NULL DEFAULT false,
  collect_customer_email BOOLEAN NOT NULL DEFAULT false,
  require_customer_email BOOLEAN NOT NULL DEFAULT false,
  whatsapp_reminders_enabled BOOLEAN NOT NULL DEFAULT true,
  whatsapp_reengagement_enabled BOOLEAN NOT NULL DEFAULT false,
  reminder_hours INTEGER NOT NULL DEFAULT 2 CHECK (reminder_hours IN (1,2)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO tenant_settings (tenant_id, reminder_hours)
SELECT id, GREATEST(1, LEAST(2, COALESCE(reminder_hours, 2)))
FROM tenants
ON CONFLICT (tenant_id) DO NOTHING;

ALTER TABLE professionals
  ADD COLUMN IF NOT EXISTS avatar_webp BYTEA,
  ADD COLUMN IF NOT EXISTS avatar_size_bytes INTEGER;

ALTER TABLE professionals DROP CONSTRAINT IF EXISTS professionals_avatar_size_check;
ALTER TABLE professionals ADD CONSTRAINT professionals_avatar_size_check
  CHECK (avatar_size_bytes IS NULL OR (avatar_size_bytes > 0 AND avatar_size_bytes <= 200000));

CREATE INDEX IF NOT EXISTS idx_professionals_avatar_updated
  ON professionals(id) WHERE avatar_webp IS NOT NULL;

-- Mantém o toggle legado de reengajamento alinhado ao novo painel.
UPDATE tenant_settings ts
SET whatsapp_reengagement_enabled = COALESCE(w.enabled, false)
FROM whatsapp_reengagement_settings w
WHERE w.tenant_id = ts.tenant_id;

-- Source: 032_commissions_and_whatsapp_rules.sql
-- ============================================================================
-- Migração 032: COMISSOES E REGUAS DE WHATSAPP POR PLANO
-- Criada em: 2026-10-08
-- ============================================================================

-- Adiciona taxa percentual padrão de comissão para o profissional (0 a 100%)
ALTER TABLE professionals
ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00 CHECK (
    commission_rate >= 0
    AND commission_rate <= 100
);

-- Adiciona opções avançadas de lembretes na configuração do estabelecimento
-- reminder_window: 'SAME_DAY' (1h ou 2h antes) ou 'DOUBLE_STEP' (24h antes + 2h antes)
ALTER TABLE tenant_settings
ADD COLUMN IF NOT EXISTS reminder_window VARCHAR(20) NOT NULL DEFAULT 'SAME_DAY' CHECK (
    reminder_window IN ('SAME_DAY', 'DOUBLE_STEP')
);

-- Adiciona toggle de pós-atendimento (feedback após conclusão do atendimento)
ALTER TABLE tenant_settings
ADD COLUMN IF NOT EXISTS post_service_message_enabled BOOLEAN NOT NULL DEFAULT false;

-- Adiciona coluna de controle de lembrete prévio de 24h na tabela de agendamentos
ALTER TABLE appointments
ADD COLUMN IF NOT EXISTS reminder_24h_sent BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS reminder_24h_sent_at TIMESTAMPTZ,
ADD COLUMN IF NOT EXISTS post_service_sent BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS post_service_sent_at TIMESTAMPTZ;

-- Source: 033_professional_avatar_versioning.sql
-- 033: versão da foto do profissional para invalidação segura de cache.
ALTER TABLE professionals
  ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ;

UPDATE professionals
   SET avatar_updated_at = COALESCE(avatar_updated_at, created_at, NOW())
 WHERE avatar_webp IS NOT NULL
   AND avatar_updated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_professionals_avatar_version
  ON professionals(id, avatar_updated_at)
  WHERE avatar_webp IS NOT NULL;

-- Source: 034_unique_billing_document.sql
-- 034_unique_billing_document.sql
-- Impede que o mesmo CPF/CNPJ seja usado para criar outro estabelecimento.
-- Um trigger é usado em vez de um índice UNIQUE para não quebrar a migração de
-- contas antigas que eventualmente já tenham documentos duplicados.

CREATE OR REPLACE FUNCTION prevent_duplicate_billing_document()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.billing_cpf_cnpj IS NULL OR NEW.billing_cpf_cnpj = '' THEN
    RETURN NEW;
  END IF;

  -- Serializa concorrência para o mesmo documento.
  PERFORM pg_advisory_xact_lock(hashtextextended('billing-document:' || NEW.billing_cpf_cnpj, 0));

  IF EXISTS (
    SELECT 1
      FROM tenants
     WHERE billing_cpf_cnpj = NEW.billing_cpf_cnpj
       AND id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'CPF/CNPJ já vinculado a outro estabelecimento'
      USING ERRCODE = '23505', CONSTRAINT = 'tenants_billing_cpf_cnpj_unique';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenants_prevent_duplicate_billing_document ON tenants;
CREATE TRIGGER tenants_prevent_duplicate_billing_document
BEFORE INSERT OR UPDATE OF billing_cpf_cnpj ON tenants
FOR EACH ROW
EXECUTE FUNCTION prevent_duplicate_billing_document();

-- Source: 035_whatsapp_message_templates.sql
-- 035_whatsapp_message_templates.sql
-- Templates persistentes para todas as mensagens automáticas/interativas do WhatsApp.

CREATE TABLE IF NOT EXISTS whatsapp_message_templates (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  message_type VARCHAR(40) NOT NULL CHECK (
    message_type IN (
      'confirmation',
      'reminder_24h',
      'reminder',
      'reschedule',
      'cancellation',
      'response_confirm',
      'response_reschedule',
      'response_cancellation',
      'response_invalid',
      'post_service',
      'reengagement'
    )
  ),
  template TEXT NOT NULL CHECK (length(trim(template)) BETWEEN 10 AND 500),
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, message_type)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_message_templates_tenant
  ON whatsapp_message_templates(tenant_id, message_type);


ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS reminder_24h_lock_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS post_service_lock_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS post_service_due_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_appointments_whatsapp_24h_reminder
  ON appointments(status, start_at, reminder_24h_sent, reminder_24h_lock_at);
CREATE INDEX IF NOT EXISTS idx_appointments_post_service
  ON appointments(status, post_service_due_at, post_service_sent, post_service_lock_at);

-- Migração idempotente dos templates padrão para os estabelecimentos existentes.
INSERT INTO whatsapp_message_templates (tenant_id, message_type, template)
SELECT t.id, v.message_type, v.template
FROM tenants t
CROSS JOIN (
  VALUES
    ('confirmation', 'Olá {{nome}}! 😊 Seu agendamento na *{{estabelecimento}}* está confirmado.\n\n📌 *Serviço:* {{servico}}\n💈 *Profissional:* {{profissional}}\n📅 *Data:* {{data}}\n⏰ *Horário:* {{hora}}\n💰 *Valor:* {{valor}}\n\n🔗 Para reagendar ou cancelar:\n{{link}}'),
    ('reminder_24h', 'Olá {{nome}}! 👋 Este é um lembrete de que você tem um atendimento amanhã na *{{estabelecimento}}*.\n\n📌 *Serviço:* {{servico}}\n💈 *Profissional:* {{profissional}}\n📅 *Data:* {{data}}\n⏰ *Horário:* {{hora}}\n\n🔗 Para reagendar ou cancelar:\n{{link}}\n\n1 - Confirmar\n2 - Reagendar\n3 - Cancelar'),
    ('reminder', 'Olá {{nome}}! 👋 Lembrando que você tem um atendimento marcado na *{{estabelecimento}}*.\n\n📌 *Serviço:* {{servico}}\n💈 *Profissional:* {{profissional}}\n📅 *Data:* {{data}}\n⏰ *Horário:* {{hora}}\n\n🔗 Para reagendar ou cancelar:\n{{link}}\n\n1 - Confirmar\n2 - Reagendar\n3 - Cancelar'),
    ('reschedule', 'Olá {{nome}}! 😊 Seu agendamento foi remarcado.\n\n📌 *Serviço:* {{servico}}\n💈 *Profissional:* {{profissional}}\n📅 *Nova data:* {{data}}\n⏰ *Novo horário:* {{hora}}\n\n🔗 Para reagendar novamente ou cancelar:\n{{link}}'),
    ('cancellation', 'Olá {{nome}}, seu agendamento de *{{servico}}* foi cancelado.\n\n📅 *Data:* {{data}}\n⏰ *Horário:* {{hora}}\n\nSe quiser marcar outro horário, acesse sua agenda:\n{{link}}'),
    ('response_confirm', 'Perfeito, {{nome}}! 😊 Seu agendamento está confirmado. Até lá!'),
    ('response_reschedule', 'Claro, {{nome}}! Para reagendar, acesse o link abaixo:\n{{link}}'),
    ('response_cancellation', 'Tudo certo, {{nome}}! Seu agendamento foi cancelado com sucesso.'),
    ('response_invalid', 'Não consegui entender sua resposta, {{nome}}. Por favor, responda com 1 - Confirmar, 2 - Reagendar ou 3 - Cancelar.'),
    ('post_service', 'Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.\n\nEsperamos que tenha gostado do seu atendimento de *{{servico}}*. Até a próxima!'),
    ('reengagement', 'Olá {{nome}}! 😊 Já faz {{dias}} dias desde seu último {{servico}} na *{{estabelecimento}}*.\n\nGostaria de agendar novamente?\n{{link}}')
) AS v(message_type, template)
ON CONFLICT (tenant_id, message_type) DO NOTHING;

-- Mantém o template legado de reengajamento sincronizado para instalações que
-- ainda consultem a tabela antiga durante a transição.
UPDATE whatsapp_reengagement_settings r
SET message_template = t.template,
    updated_at = NOW()
FROM whatsapp_message_templates t
WHERE t.tenant_id = r.tenant_id
  AND t.message_type = 'reengagement';

-- Source: 036_global_accounts_and_establishments.sql
-- Refuse conflicting legacy slugs rather than changing existing public links silently.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM tenants WHERE slug IN ('estabelecimentos','conta','login','agenda','metricas','servicos','profissionais','clientes','whatsapp','plano','onboarding','configuracoes')) THEN
  RAISE EXCEPTION 'Slugs legados conflitam com rotas administrativas. Execute db:preflight-accounts antes de migrar.';
 END IF;
END $$;
-- Additive migration: existing tenant/resource IDs and external billing IDs remain intact.
-- Credentials become global; member_id on legacy token tables now denotes account_users.id.
CREATE TABLE account_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(255) NOT NULL,
 email varchar(255) NOT NULL, password_hash text NOT NULL,
 is_active boolean NOT NULL DEFAULT true, email_verified boolean NOT NULL DEFAULT false,
 email_verified_at timestamptz, password_changed_at timestamptz NOT NULL DEFAULT now(),
 last_login_at timestamptz, last_login_ip varchar(64), created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$')
);
CREATE UNIQUE INDEX account_users_email_unique ON account_users(lower(email));
INSERT INTO account_users(id,name,email,password_hash,is_active,email_verified,email_verified_at,password_changed_at,last_login_at,last_login_ip,created_at)
 SELECT id,name,lower(email),password_hash,is_active,email_verified,email_verified_at,password_changed_at,last_login_at,last_login_ip,created_at FROM tenant_members;
CREATE TABLE accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_user_id uuid REFERENCES account_users(id) ON DELETE RESTRICT,
 document varchar(14) UNIQUE, establishment_limit integer NOT NULL DEFAULT 3 CHECK(establishment_limit >= 1),
 additional_establishment_slots integer NOT NULL DEFAULT 0 CHECK(additional_establishment_slots >= 0),
 trial_used_at timestamptz, trial_tenant_id uuid, trial_ends_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(document IS NULL OR document ~ '^(\d{11}|\d{14})$')
);
-- Duplicate legacy documents deliberately abort rather than merging unrelated owners.
INSERT INTO accounts(id,owner_user_id,document,trial_used_at,trial_tenant_id,trial_ends_at,created_at)
 SELECT t.id,(SELECT m.id FROM tenant_members m WHERE m.tenant_id=t.id AND m.role='owner' ORDER BY m.created_at,m.id LIMIT 1),
 NULLIF(regexp_replace(coalesce(t.billing_cpf_cnpj,''),'[^0-9]','','g'),''),
 CASE WHEN coalesce(t.is_demo,false) THEN NULL ELSE t.created_at END,
 CASE WHEN coalesce(t.is_demo,false) THEN NULL ELSE t.id END,
 CASE WHEN coalesce(t.is_demo,false) THEN NULL ELSE t.trial_ends_at END,t.created_at FROM tenants t;
ALTER TABLE tenants ADD COLUMN account_id uuid REFERENCES accounts(id) ON DELETE RESTRICT;
UPDATE tenants SET account_id=id;
UPDATE tenants t SET billing_cpf_cnpj=a.document FROM accounts a WHERE a.id=t.account_id;
ALTER TABLE tenants ALTER COLUMN account_id SET NOT NULL;
CREATE INDEX tenants_account_id_idx ON tenants(account_id);
ALTER TABLE tenant_members ADD COLUMN user_id uuid REFERENCES account_users(id) ON DELETE RESTRICT;
UPDATE tenant_members SET user_id=id;
ALTER TABLE tenant_members ALTER COLUMN user_id SET NOT NULL;
CREATE UNIQUE INDEX tenant_members_user_tenant_unique ON tenant_members(tenant_id,user_id);
DROP INDEX IF EXISTS uq_tenant_members_email_lower;
CREATE UNIQUE INDEX tenant_members_email_tenant_unique ON tenant_members(tenant_id,lower(email));
ALTER TABLE auth_sessions DROP CONSTRAINT auth_sessions_member_tenant_fk;
ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_global_user_fk FOREIGN KEY(member_id) REFERENCES account_users(id) ON DELETE CASCADE;
ALTER TABLE auth_sessions ALTER COLUMN tenant_id DROP NOT NULL;
ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_tenant_fk FOREIGN KEY(tenant_id) REFERENCES tenants(id) ON DELETE SET NULL;
ALTER TABLE email_verification_tokens DROP CONSTRAINT email_verification_tokens_member_id_fkey;
ALTER TABLE email_verification_tokens ADD FOREIGN KEY(member_id) REFERENCES account_users(id) ON DELETE CASCADE;
ALTER TABLE password_reset_tokens DROP CONSTRAINT password_reset_tokens_member_id_fkey;
ALTER TABLE password_reset_tokens ADD FOREIGN KEY(member_id) REFERENCES account_users(id) ON DELETE CASCADE;
DROP TRIGGER IF EXISTS tenants_prevent_duplicate_billing_document ON tenants;
DROP FUNCTION IF EXISTS prevent_duplicate_billing_document();

-- Bootstrap first-time registrations and ephemeral demos in existing creation paths.
CREATE FUNCTION provision_tenant_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.account_id IS NULL THEN
  INSERT INTO accounts(document,trial_used_at,trial_tenant_id,trial_ends_at)
   VALUES(NULLIF(regexp_replace(coalesce(NEW.billing_cpf_cnpj,''),'[^0-9]','','g'),''),
    CASE WHEN coalesce(NEW.is_demo,false) THEN NULL ELSE now() END,
    CASE WHEN coalesce(NEW.is_demo,false) THEN NULL ELSE NEW.id END,
    CASE WHEN coalesce(NEW.is_demo,false) THEN NULL ELSE NEW.trial_ends_at END) RETURNING id INTO NEW.account_id;
 ELSE
  -- Row lock serializes all creation attempts for an account.
  PERFORM 1 FROM accounts a WHERE a.id=NEW.account_id FOR UPDATE;
  IF (SELECT count(*) FROM tenants WHERE account_id=NEW.account_id) >=
     (SELECT establishment_limit+additional_establishment_slots FROM accounts WHERE id=NEW.account_id) THEN
   RAISE EXCEPTION 'Limite de estabelecimentos atingido' USING ERRCODE='23514',CONSTRAINT='account_establishment_limit';
  END IF;
  -- Additional units never receive a trial, even during the original trial.
  NEW.subscription_status := 'suspended'; NEW.trial_ends_at := now();
 END IF;
 NEW.billing_cpf_cnpj := (SELECT document FROM accounts WHERE id=NEW.account_id);
 RETURN NEW;
END $$;
CREATE TRIGGER tenants_provision_account BEFORE INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION provision_tenant_account();
CREATE FUNCTION provision_global_user() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.user_id IS NULL THEN
  INSERT INTO account_users(id,name,email,password_hash,is_active,email_verified,email_verified_at,password_changed_at)
   VALUES(NEW.id,NEW.name,lower(NEW.email),NEW.password_hash,NEW.is_active,NEW.email_verified,NEW.email_verified_at,NEW.password_changed_at);
  NEW.user_id:=NEW.id;
 END IF;
 IF NEW.role='owner' THEN
  UPDATE accounts SET owner_user_id=NEW.user_id WHERE id=(SELECT account_id FROM tenants WHERE id=NEW.tenant_id) AND owner_user_id IS NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tenant_members_provision_user BEFORE INSERT ON tenant_members FOR EACH ROW EXECUTE FUNCTION provision_global_user();
CREATE FUNCTION protect_account_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.document IS NOT NULL AND NEW.document IS DISTINCT FROM OLD.document THEN
  RAISE EXCEPTION 'O documento da conta não pode ser substituído' USING ERRCODE='23514';
 END IF;
 IF OLD.trial_used_at IS NOT NULL AND (NEW.trial_used_at IS NULL OR NEW.trial_tenant_id IS DISTINCT FROM OLD.trial_tenant_id OR NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at) THEN
  RAISE EXCEPTION 'O benefício de teste já foi concedido' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER accounts_protect_identity BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION protect_account_identity();
CREATE FUNCTION protect_tenant_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.account_id IS DISTINCT FROM OLD.account_id THEN RAISE EXCEPTION 'Transferência de conta não permitida' USING ERRCODE='23514'; END IF;
 IF NEW.billing_cpf_cnpj IS DISTINCT FROM (SELECT document FROM accounts WHERE id=NEW.account_id) THEN
  RAISE EXCEPTION 'Documento pertence à conta responsável' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tenants_protect_account BEFORE UPDATE OF account_id,billing_cpf_cnpj ON tenants FOR EACH ROW EXECUTE FUNCTION protect_tenant_account();
-- Durable document claims survive account/establishment deletion; no trial recycling.
CREATE TABLE account_document_claims(document varchar(14) PRIMARY KEY, claimed_at timestamptz NOT NULL DEFAULT now());
INSERT INTO account_document_claims(document,claimed_at) SELECT document,coalesce(trial_used_at,created_at) FROM accounts WHERE document IS NOT NULL;
CREATE FUNCTION claim_account_document_once() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.document IS NOT NULL AND (TG_OP='INSERT' OR OLD.document IS NULL) THEN
  INSERT INTO account_document_claims(document) VALUES(NEW.document);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER accounts_claim_document AFTER INSERT OR UPDATE OF document ON accounts FOR EACH ROW EXECUTE FUNCTION claim_account_document_once();

ALTER TABLE auth_sessions ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
UPDATE auth_sessions s SET is_demo=t.is_demo FROM tenants t WHERE t.id=s.tenant_id;
CREATE FUNCTION prevent_new_tenant_trial() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE a accounts%ROWTYPE;
BEGIN
 IF coalesce(NEW.is_demo,false) THEN RETURN NEW; END IF;
 SELECT * INTO a FROM accounts WHERE id=NEW.account_id;
 IF NEW.subscription_status='trialing' AND (NEW.id IS DISTINCT FROM a.trial_tenant_id OR NEW.trial_ends_at>a.trial_ends_at) THEN
  RAISE EXCEPTION 'Teste gratuito pertence somente à primeira unidade' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tenants_trial_guard BEFORE UPDATE OF subscription_status,trial_ends_at ON tenants FOR EACH ROW EXECUTE FUNCTION prevent_new_tenant_trial();
CREATE TABLE establishment_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 invited_by_user_id uuid NOT NULL REFERENCES account_users(id) ON DELETE RESTRICT,
 email varchar(255) NOT NULL, role varchar(20) NOT NULL CHECK(role IN('reception','staff')),
 token_hash char(64) NOT NULL UNIQUE, expires_at timestamptz NOT NULL, accepted_at timestamptz,
 revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),CHECK(expires_at>created_at)
);
CREATE UNIQUE INDEX establishment_invitation_pending_unique ON establishment_invitations(tenant_id,lower(email)) WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE UNIQUE INDEX tenants_asaas_subscription_unique ON tenants(asaas_subscription_id) WHERE asaas_subscription_id IS NOT NULL;
CREATE UNIQUE INDEX tenants_asaas_checkout_unique ON tenants(asaas_checkout_id) WHERE asaas_checkout_id IS NOT NULL;
CREATE UNIQUE INDEX tenants_pending_payment_unique ON tenants(pending_plan_payment_id) WHERE pending_plan_payment_id IS NOT NULL;

-- Source: 037_divulgacao_links.sql
CREATE TABLE IF NOT EXISTS tenant_promotion_links (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 code TEXT NOT NULL UNIQUE,
 name VARCHAR(120) NOT NULL,
 location_name VARCHAR(160) NOT NULL DEFAULT '',
 channel VARCHAR(16) NOT NULL DEFAULT 'qr' CHECK (channel IN ('qr','nfc','both')),
 target VARCHAR(16) NOT NULL DEFAULT 'agenda' CHECK (target IN ('agenda')),
 foreground VARCHAR(7) NOT NULL DEFAULT '#000000',
 is_active BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tenant_promotion_links_tenant ON tenant_promotion_links(tenant_id);
CREATE TABLE IF NOT EXISTS tenant_promotion_daily_stats (
 link_id UUID NOT NULL REFERENCES tenant_promotion_links(id) ON DELETE CASCADE,
 day DATE NOT NULL DEFAULT CURRENT_DATE,
 hits INTEGER NOT NULL DEFAULT 0 CHECK (hits >= 0),
 PRIMARY KEY(link_id, day)
);

-- Source: 038_promotion_customization.sql
-- Identidade visual persistente dos pontos de divulgação.
ALTER TABLE tenant_promotion_links ADD COLUMN IF NOT EXISTS background VARCHAR(7) NOT NULL DEFAULT '#FFFFFF';
ALTER TABLE tenant_promotion_links ADD COLUMN IF NOT EXISTS qr_style VARCHAR(12) NOT NULL DEFAULT 'square';
ALTER TABLE tenant_promotion_links ADD COLUMN IF NOT EXISTS logo_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tenant_promotion_links ADD CONSTRAINT tenant_promotion_qr_style_check CHECK (qr_style IN ('square','rounded','dots'));
CREATE INDEX IF NOT EXISTS idx_promotion_tenant_order ON tenant_promotion_links(tenant_id,created_at,id);

-- Source: 039_club_subscriptions_foundation.sql
-- FolhaAgenda: fundacao do dominio de clubes. Sem alteracoes destrutivas.
CREATE TABLE IF NOT EXISTS club_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 name varchar(160) NOT NULL, slug varchar(100) NOT NULL, description text,
 price_cents integer NOT NULL CHECK(price_cents > 0), cycle_months smallint NOT NULL CHECK(cycle_months IN (1,3,6,12)),
 status varchar(16) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
 max_members integer CHECK(max_members IS NULL OR max_members > 0),
 branding jsonb NOT NULL DEFAULT '{}'::jsonb, policies jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(tenant_id,slug), UNIQUE(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS club_plan_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
 plan_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
 terms jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,plan_id) REFERENCES club_plans(tenant_id,id) ON DELETE RESTRICT,
 UNIQUE(tenant_id,plan_id,version), UNIQUE(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS club_plan_benefits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, plan_id uuid NOT NULL,
 service_id uuid, benefit_type varchar(20) NOT NULL CHECK(benefit_type IN ('credits','unlimited','discount','perk')),
 credits integer CHECK(credits IS NULL OR credits>0), discount_basis_points integer CHECK(discount_basis_points BETWEEN 0 AND 10000),
 config jsonb NOT NULL DEFAULT '{}'::jsonb,
 FOREIGN KEY(tenant_id,plan_id) REFERENCES club_plans(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,service_id) REFERENCES services(tenant_id,id) ON DELETE RESTRICT,
 UNIQUE(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS club_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL,
 plan_id uuid NOT NULL, plan_version_id uuid NOT NULL, customer_id uuid NOT NULL,
 status varchar(24) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','grace','suspended','cancel_at_period_end','canceled','expired')),
 asaas_subscription_id varchar(150), period_start timestamptz, period_end timestamptz,
 grace_ends_at timestamptz, cancel_at_period_end boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,plan_id) REFERENCES club_plans(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,plan_version_id) REFERENCES club_plan_versions(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE RESTRICT,
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,asaas_subscription_id)
);
CREATE TABLE IF NOT EXISTS club_subscription_members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, subscription_id uuid NOT NULL,
 customer_id uuid NOT NULL, role varchar(16) NOT NULL CHECK(role IN ('holder','dependent')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,subscription_id) REFERENCES club_subscriptions(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE RESTRICT,
 UNIQUE(tenant_id,subscription_id,customer_id), UNIQUE(tenant_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS club_one_holder_per_subscription ON club_subscription_members(tenant_id,subscription_id) WHERE role='holder';
CREATE TABLE IF NOT EXISTS club_billing_cycles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, subscription_id uuid NOT NULL,
 starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
 status varchar(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','overdue','refunded','void')),
 FOREIGN KEY(tenant_id,subscription_id) REFERENCES club_subscriptions(tenant_id,id) ON DELETE RESTRICT,
 CHECK(ends_at>starts_at), UNIQUE(tenant_id,subscription_id,starts_at), UNIQUE(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS club_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, billing_cycle_id uuid NOT NULL,
 provider varchar(20) NOT NULL DEFAULT 'asaas', provider_payment_id varchar(150),
 amount_cents integer NOT NULL CHECK(amount_cents>=0),
 status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','overdue','refunded','failed','canceled')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,billing_cycle_id) REFERENCES club_billing_cycles(tenant_id,id) ON DELETE RESTRICT,
 UNIQUE(tenant_id,provider,provider_payment_id), UNIQUE(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS club_credit_allocations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, subscription_id uuid NOT NULL,
 billing_cycle_id uuid NOT NULL, benefit_id uuid NOT NULL,
 amount integer NOT NULL CHECK(amount>0), expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,subscription_id) REFERENCES club_subscriptions(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,billing_cycle_id) REFERENCES club_billing_cycles(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,benefit_id) REFERENCES club_plan_benefits(tenant_id,id) ON DELETE RESTRICT,
 UNIQUE(tenant_id,billing_cycle_id,benefit_id), UNIQUE(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS club_credit_ledger (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, allocation_id uuid NOT NULL,
 delta integer NOT NULL CHECK(delta<>0), operation varchar(20) NOT NULL CHECK(operation IN ('grant','reserve','release','consume','expire','adjust','refund')),
 operation_key varchar(180) NOT NULL, appointment_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,allocation_id) REFERENCES club_credit_allocations(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,appointment_id) REFERENCES appointments(tenant_id,id) ON DELETE RESTRICT,
 UNIQUE(tenant_id,operation_key)
);
CREATE TABLE IF NOT EXISTS club_access_settings (
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
 qr_enabled boolean NOT NULL DEFAULT true, nfc_enabled boolean NOT NULL DEFAULT true,
 kiosk_enabled boolean NOT NULL DEFAULT false, require_staff_approval boolean NOT NULL DEFAULT true,
 qr_ttl_seconds integer NOT NULL DEFAULT 60 CHECK(qr_ttl_seconds BETWEEN 15 AND 300),
 settings jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS club_access_credentials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, subscription_id uuid NOT NULL,
 kind varchar(16) NOT NULL CHECK(kind IN ('nfc_basic','nfc_secure','printed')),
 credential_hash varchar(128) NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,subscription_id) REFERENCES club_subscriptions(tenant_id,id) ON DELETE RESTRICT,
 UNIQUE(tenant_id,credential_hash), UNIQUE(tenant_id,id)
);
CREATE TABLE IF NOT EXISTS club_access_challenges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, subscription_id uuid NOT NULL,
 token_hash varchar(128) NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz,
 FOREIGN KEY(tenant_id,subscription_id) REFERENCES club_subscriptions(tenant_id,id) ON DELETE CASCADE,
 UNIQUE(tenant_id,token_hash)
);
CREATE TABLE IF NOT EXISTS club_checkins (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, subscription_id uuid NOT NULL,
 credential_id uuid, appointment_id uuid, method varchar(20) NOT NULL CHECK(method IN ('qr','nfc','printed','manual')),
 status varchar(20) NOT NULL CHECK(status IN ('accepted','denied')),
 actor_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,subscription_id) REFERENCES club_subscriptions(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,credential_id) REFERENCES club_access_credentials(tenant_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(tenant_id,appointment_id) REFERENCES appointments(tenant_id,id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS club_webhook_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
 provider varchar(20) NOT NULL DEFAULT 'asaas', provider_event_id varchar(180) NOT NULL,
 event_type varchar(120) NOT NULL, payload jsonb NOT NULL,
 status varchar(20) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processed','failed')),
 received_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz,
 UNIQUE(provider,provider_event_id)
);
CREATE TABLE IF NOT EXISTS club_audit_log (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
 actor_id uuid, action varchar(100) NOT NULL, target_type varchar(80) NOT NULL, target_id uuid,
 details jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_club_subscriptions_customer ON club_subscriptions(tenant_id,customer_id,status);
CREATE INDEX IF NOT EXISTS idx_club_ledger_allocation ON club_credit_ledger(tenant_id,allocation_id,created_at);
CREATE INDEX IF NOT EXISTS idx_club_checkins_recent ON club_checkins(tenant_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_club_challenges_expiry ON club_access_challenges(expires_at) WHERE used_at IS NULL;

-- Source: 040_club_payment_integrity.sql
-- Payment lifecycle integrity: additive, no existing data modified.
ALTER TABLE club_payments ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
ALTER TABLE club_payments ADD COLUMN IF NOT EXISTS provider_event_id varchar(180);
ALTER TABLE club_payments ADD COLUMN IF NOT EXISTS failure_reason text;
ALTER TABLE club_billing_cycles ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE club_subscriptions ADD COLUMN IF NOT EXISTS last_payment_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS idx_club_payments_provider_event ON club_payments(provider,provider_event_id) WHERE provider_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_club_payments_cycle_status ON club_payments(tenant_id,billing_cycle_id,status);
CREATE INDEX IF NOT EXISTS idx_club_billing_due ON club_billing_cycles(tenant_id,ends_at) WHERE status='pending';
-- Avoid multiple concurrent active subscriptions for the same plan and customer.
CREATE UNIQUE INDEX IF NOT EXISTS idx_club_unique_live_subscription ON club_subscriptions(tenant_id,plan_id,customer_id) WHERE status IN ('pending','active','grace','suspended','cancel_at_period_end');

-- Source: 041_club_credit_integrity.sql
-- Credit allocations are granted only when the billing cycle is paid.
-- A reservation/consumption is uniquely bound to one appointment and benefit.
CREATE INDEX IF NOT EXISTS club_credit_allocations_eligible_idx ON club_credit_allocations(tenant_id,subscription_id,benefit_id,expires_at);
CREATE INDEX IF NOT EXISTS club_credit_ledger_appointment_idx ON club_credit_ledger(tenant_id,appointment_id,operation);
-- For future grants, use a unique operation_key of 'grant:<allocation-id>' and amount=allocation.amount.
-- Existing allocations must be reconciled before enabling the credit API.

-- Source: 042_club_grant_integrity.sql
-- A single grant ledger entry per allocation, even across different operation keys.
CREATE UNIQUE INDEX IF NOT EXISTS idx_club_one_grant_per_allocation
  ON club_credit_ledger(tenant_id,allocation_id) WHERE operation='grant';
-- Lookups used for subscription benefit evaluation and cycle grant operations.
CREATE INDEX IF NOT EXISTS idx_club_benefits_by_plan
  ON club_plan_benefits(tenant_id,plan_id,benefit_type);
CREATE INDEX IF NOT EXISTS idx_club_allocations_by_subscription
  ON club_credit_allocations(tenant_id,subscription_id,benefit_id,expires_at);

-- Source: 043_club_merchant_asaas.sql
-- Isolated merchant payment credentials. Never reuse SaaS billing credentials.
CREATE TABLE IF NOT EXISTS club_merchant_payment_accounts (
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
 provider varchar(16) NOT NULL DEFAULT 'asaas' CHECK (provider='asaas'),
 environment varchar(16) NOT NULL CHECK (environment IN ('sandbox','production')),
 encrypted_api_key text NOT NULL,
 api_key_fingerprint char(64) NOT NULL,
 webhook_token_hash char(64) NOT NULL,
 enabled boolean NOT NULL DEFAULT false,
 verified_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_club_merchant_webhook_token ON club_merchant_payment_accounts(webhook_token_hash) WHERE enabled;
ALTER TABLE club_payments ADD COLUMN IF NOT EXISTS provider_subscription_id varchar(150);
CREATE INDEX IF NOT EXISTS idx_club_payments_provider_subscription ON club_payments(tenant_id,provider_subscription_id) WHERE provider_subscription_id IS NOT NULL;

-- Source: 044_club_checkout_foundation.sql
-- Checkout correlation and merchant-specific provider identifiers.
ALTER TABLE club_subscriptions ADD COLUMN IF NOT EXISTS asaas_customer_id varchar(150);
ALTER TABLE club_subscriptions ADD COLUMN IF NOT EXISTS checkout_key varchar(120);
ALTER TABLE club_subscriptions ADD COLUMN IF NOT EXISTS checkout_state varchar(20) NOT NULL DEFAULT 'created'
 CHECK(checkout_state IN ('created','provider_pending','ready','failed'));
CREATE UNIQUE INDEX IF NOT EXISTS club_checkout_key_tenant ON club_subscriptions(tenant_id,checkout_key) WHERE checkout_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS club_provider_subscription_tenant ON club_subscriptions(tenant_id,asaas_subscription_id) WHERE asaas_subscription_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS club_checkout_pending ON club_subscriptions(tenant_id,created_at) WHERE checkout_state='provider_pending';
ALTER TABLE club_payments ADD COLUMN IF NOT EXISTS billing_type varchar(20) CHECK(billing_type IN ('CREDIT_CARD','PIX','BOLETO'));
ALTER TABLE club_payments ADD COLUMN IF NOT EXISTS due_date date;

-- Source: 045_club_family_members.sql
-- Metadata for household membership. Existing club_subscription_members remains authoritative.
ALTER TABLE club_subscription_members
  ADD COLUMN IF NOT EXISTS benefits_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE club_subscription_members
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_club_members_by_customer
  ON club_subscription_members(tenant_id,customer_id,subscription_id);
-- Existing dependents default to no benefit sharing until explicitly authorized.

-- Source: 045_club_member_portal.sql
-- Portal de assinantes: tokens de acesso de uso unico e sessoes revogaveis.
CREATE TABLE IF NOT EXISTS club_portal_login_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, customer_id uuid NOT NULL,
 token_hash char(64) NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
 used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS club_portal_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, customer_id uuid NOT NULL,
 token_hash char(64) NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
 revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_club_portal_login_customer ON club_portal_login_tokens(tenant_id,customer_id,expires_at);
CREATE INDEX IF NOT EXISTS idx_club_portal_sessions_customer ON club_portal_sessions(tenant_id,customer_id,expires_at);

-- Source: 047_club_one_reservation_per_booking.sql
-- Fail safely if legacy data contains multiple reservations for one booking.
-- Resolve duplicates before retrying this migration; never delete ledger entries automatically.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM club_credit_ledger
    WHERE operation='reserve' AND appointment_id IS NOT NULL
    GROUP BY tenant_id, appointment_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate club reservations exist; reconcile before migration 047';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS club_credit_one_reservation_per_appointment
  ON club_credit_ledger (tenant_id, appointment_id)
  WHERE operation='reserve' AND appointment_id IS NOT NULL;

-- Source: 048_club_customer_accounts.sql
-- Customer identity is global; subscriptions and booking customers remain tenant-scoped.
CREATE TABLE IF NOT EXISTS club_customer_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name varchar(255) NOT NULL,
 cpf_lookup_hash char(64) NOT NULL UNIQUE,
 cpf_ciphertext text NOT NULL,
 whatsapp varchar(16) NOT NULL UNIQUE,
 password_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (whatsapp ~ '^\+55[0-9]{11}$')
);

CREATE TABLE IF NOT EXISTS club_customer_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES club_customer_accounts(id) ON DELETE CASCADE,
 token_hash char(64) NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_club_customer_sessions_account ON club_customer_sessions(account_id,expires_at);

CREATE TABLE IF NOT EXISTS club_customer_tenant_links (
 tenant_id uuid NOT NULL,
 customer_id uuid NOT NULL,
 account_id uuid NOT NULL REFERENCES club_customer_accounts(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,account_id),
 UNIQUE (tenant_id,customer_id),
 FOREIGN KEY (tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE RESTRICT
);

-- Source: 049_club_mercadopago_connection.sql
-- Independent seller-owned Mercado Pago credentials. Never mix with SaaS billing.
CREATE TABLE IF NOT EXISTS club_merchant_mercadopago_accounts (
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
 mp_user_id varchar(80) NOT NULL,
 encrypted_access_token text NOT NULL,
 encrypted_refresh_token text NOT NULL,
 access_token_expires_at timestamptz NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 connected_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS club_mp_merchant_user_unique ON club_merchant_mercadopago_accounts(mp_user_id) WHERE enabled;

-- Source: 050_club_payment_provider_selection.sql
-- Provider selection is tenant-scoped. Existing Asaas subscriptions remain Asaas.
CREATE TABLE IF NOT EXISTS club_merchant_payment_preferences (
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
 preferred_provider varchar(20) NOT NULL DEFAULT 'asaas' CHECK(preferred_provider IN ('asaas','mercadopago')),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE club_subscriptions ADD COLUMN IF NOT EXISTS payment_provider varchar(20) NOT NULL DEFAULT 'asaas';
ALTER TABLE club_subscriptions ADD CONSTRAINT club_subscriptions_payment_provider_valid CHECK (payment_provider IN ('asaas','mercadopago'));
ALTER TABLE club_subscriptions ADD COLUMN IF NOT EXISTS provider_subscription_id varchar(150);
CREATE UNIQUE INDEX IF NOT EXISTS club_provider_subscription_external_unique
 ON club_subscriptions(tenant_id,payment_provider,provider_subscription_id)
 WHERE provider_subscription_id IS NOT NULL;

-- Source: 051_club_mercadopago_reconciliation.sql
-- Forward-only Mercado Pago audit and reconciliation bookkeeping.
CREATE TABLE IF NOT EXISTS club_payment_reconciliation_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 provider varchar(20) NOT NULL CHECK(provider IN ('asaas','mercadopago')),
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 scanned_count integer NOT NULL DEFAULT 0 CHECK(scanned_count>=0),
 updated_count integer NOT NULL DEFAULT 0 CHECK(updated_count>=0),
 failure_count integer NOT NULL DEFAULT 0 CHECK(failure_count>=0)
);
CREATE INDEX IF NOT EXISTS idx_club_payment_reconciliation_provider_started
 ON club_payment_reconciliation_runs(provider,started_at DESC);

-- Source: 052_club_public_categories.sql
-- Categoria do plano para descoberta pública; clubes antigos ficam em "outros" até classificação.
ALTER TABLE club_plans ADD COLUMN IF NOT EXISTS category varchar(32) NOT NULL DEFAULT 'outros';
ALTER TABLE club_plans DROP CONSTRAINT IF EXISTS club_plans_category_check;
ALTER TABLE club_plans ADD CONSTRAINT club_plans_category_check CHECK (category IN ('barbearia','manicure','cabeleireiro','estetica','clinica','spa','outros'));
CREATE INDEX IF NOT EXISTS idx_club_plans_public_category ON club_plans(category,price_cents,tenant_id) WHERE status='published';

-- Source: 053_public_rescheduling_essential.sql
-- O reagendamento pelo cliente passa a estar disponível em todos os planos.
-- Altera apenas o padrão futuro; preserva as preferências já salvas pelos estabelecimentos.
ALTER TABLE tenant_settings
  ALTER COLUMN allow_customer_reschedule SET DEFAULT true;

-- Source: 054_agenda_workflow_reliability.sql
-- 054_agenda_workflow_reliability.sql
-- Upgrade only the untouched stock post-service message. Preserve custom templates.
UPDATE whatsapp_message_templates
   SET template = $new$Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.

Como foi seu atendimento de *{{servico}}*? Você gostou do serviço e tudo aconteceu como esperado? Sua opinião é muito importante para nós.

Até a próxima!$new$,
       updated_at = NOW()
 WHERE message_type = 'post_service'
   AND (template = $old$Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.

Esperamos que tenha gostado do seu atendimento de *{{servico}}*. Até a próxima!$old$
     OR replace(template, chr(92) || 'n', chr(10)) = $old$Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.

Esperamos que tenha gostado do seu atendimento de *{{servico}}*. Até a próxima!$old$);

-- Source: 055_tenant_address.sql
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS address_postal_code varchar(8),
  ADD COLUMN IF NOT EXISTS address_street varchar(180),
  ADD COLUMN IF NOT EXISTS address_number varchar(30),
  ADD COLUMN IF NOT EXISTS address_complement varchar(120),
  ADD COLUMN IF NOT EXISTS address_neighborhood varchar(120),
  ADD COLUMN IF NOT EXISTS address_city varchar(120),
  ADD COLUMN IF NOT EXISTS address_state char(2),
  ADD COLUMN IF NOT EXISTS address_latitude double precision,
  ADD COLUMN IF NOT EXISTS address_longitude double precision,
  ADD CONSTRAINT tenants_address_coordinates_pair CHECK (
    ((address_latitude IS NULL) = (address_longitude IS NULL)) AND
    (address_latitude IS NULL OR (address_latitude BETWEEN -90 AND 90 AND address_longitude BETWEEN -180 AND 180))
  );

-- Source: 056_whatsapp_individual_inbox.sql
-- Idempotency claims for individual Evolution message events. This is kept
-- separate from whatsapp_messages so existing duplicate history is preserved.
CREATE TABLE IF NOT EXISTS whatsapp_inbound_events (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider_message_id varchar(120) NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing','processed','failed')),
  received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  PRIMARY KEY (tenant_id, provider_message_id)
);

CREATE INDEX IF NOT EXISTS whatsapp_inbound_events_updated_idx
  ON whatsapp_inbound_events(updated_at)
  WHERE status <> 'processed';

-- Source: 057_establishment_removal.sql
-- Permite apagar integralmente os dados tenant-scoped quando o responsável
-- remove explicitamente o estabelecimento após quitar suas obrigações.
DO $$
DECLARE
  fk record;
  definition text;
BEGIN
  FOR fk IN
    SELECT con.conname, con.conrelid::regclass AS child_table,
           con.confrelid::regclass AS parent_table
    FROM pg_constraint con
    JOIN pg_class child ON child.oid=con.conrelid
    JOIN pg_namespace child_ns ON child_ns.oid=child.relnamespace
    JOIN pg_class parent ON parent.oid=con.confrelid
    JOIN pg_namespace parent_ns ON parent_ns.oid=parent.relnamespace
    WHERE con.contype='f' AND con.confdeltype IN ('r','a','n')
      AND child_ns.nspname=current_schema() AND parent_ns.nspname=current_schema()
      AND EXISTS (SELECT 1 FROM information_schema.columns c
                  WHERE c.table_schema=current_schema() AND c.table_name=child.relname AND c.column_name='tenant_id')
      -- Account sessions are global; preserve them with their existing SET NULL behavior.
      AND child.relname <> 'auth_sessions'
      AND (parent.relname='tenants' OR EXISTS (SELECT 1 FROM information_schema.columns c
                  WHERE c.table_schema=current_schema() AND c.table_name=parent.relname AND c.column_name='tenant_id'))
  LOOP
    definition := pg_get_constraintdef((SELECT oid FROM pg_constraint
      WHERE conrelid=fk.child_table AND conname=fk.conname));
    definition := regexp_replace(definition, ' ON DELETE RESTRICT', ' ON DELETE CASCADE');
    definition := regexp_replace(definition, ' ON DELETE NO ACTION', ' ON DELETE CASCADE');
    -- PostgreSQL emits column lists for composite FKs, for example
    -- "ON DELETE SET NULL (user_id)". Replace the full clause so that the
    -- column list is not left behind after converting it to CASCADE.
    definition := regexp_replace(definition, ' ON DELETE SET NULL( \([^)]*\))?', ' ON DELETE CASCADE');
    IF definition !~ ' ON DELETE ' THEN
      definition := definition || ' ON DELETE CASCADE';
    END IF;
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', fk.child_table, fk.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', fk.child_table, fk.conname, definition);
  END LOOP;
END $$;

-- Source: 058_club_portal_management.sql
ALTER TABLE club_customer_accounts
  ADD COLUMN IF NOT EXISTS consent_messages boolean NOT NULL DEFAULT false;

UPDATE club_customer_accounts a SET consent_messages = EXISTS (
  SELECT 1 FROM club_customer_tenant_links l
  JOIN customers c ON c.tenant_id=l.tenant_id AND c.id=l.customer_id
  WHERE l.account_id=a.id AND c.consent_messages=true
) WHERE a.consent_messages=false;

ALTER TABLE club_subscriptions
  ADD COLUMN IF NOT EXISTS billing_type varchar(20) NOT NULL DEFAULT 'PIX';

ALTER TABLE club_subscriptions
  ADD COLUMN IF NOT EXISTS pending_plan_id uuid,
  ADD COLUMN IF NOT EXISTS pending_plan_version_id uuid;

ALTER TABLE club_subscriptions
  ADD CONSTRAINT club_subscriptions_pending_plan_fk
  FOREIGN KEY (tenant_id,pending_plan_id) REFERENCES club_plans(tenant_id,id) ON DELETE RESTRICT;

ALTER TABLE club_subscriptions
  ADD CONSTRAINT club_subscriptions_pending_plan_version_fk
  FOREIGN KEY (tenant_id,pending_plan_version_id) REFERENCES club_plan_versions(tenant_id,id) ON DELETE RESTRICT;

ALTER TABLE club_subscriptions
  ADD CONSTRAINT club_subscriptions_pending_plan_pair
  CHECK ((pending_plan_id IS NULL) = (pending_plan_version_id IS NULL));

ALTER TABLE club_subscriptions
  ADD CONSTRAINT club_subscriptions_billing_type_valid
  CHECK (billing_type IN ('PIX','BOLETO','CREDIT_CARD'));

UPDATE club_subscriptions s
SET billing_type = COALESCE((
  SELECT p.billing_type FROM club_payments p
  JOIN club_billing_cycles c ON c.tenant_id=p.tenant_id AND c.id=p.billing_cycle_id
  WHERE c.tenant_id=s.tenant_id AND c.subscription_id=s.id
  ORDER BY p.created_at DESC LIMIT 1
), 'PIX');

-- Source: 059_service_commissions.sql
-- Permite configurar repasse percentual ou fixo por profissional e serviço.
ALTER TABLE professional_services
  ADD COLUMN IF NOT EXISTS commission_type VARCHAR(12),
  ADD COLUMN IF NOT EXISTS commission_value NUMERIC(10, 2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'professional_services_commission_valid'
       AND conrelid = 'professional_services'::regclass
  ) THEN
    ALTER TABLE professional_services
      ADD CONSTRAINT professional_services_commission_valid CHECK (
        (commission_type IS NULL AND commission_value IS NULL)
        OR (commission_type = 'percentage' AND commission_value IS NOT NULL AND commission_value >= 0 AND commission_value <= 100)
        OR (commission_type = 'fixed' AND commission_value IS NOT NULL AND commission_value >= 0)
      );
  END IF;
END $$;

-- Source: 060_whatsapp_job_outbox.sql
-- Durable handoff between PostgreSQL and BullMQ. The database remains the
-- source of truth when Redis is unavailable or a process stops mid-dispatch.
CREATE TABLE IF NOT EXISTS whatsapp_job_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  dedupe_key TEXT UNIQUE,
  job_kind VARCHAR(40) NOT NULL,
  payload JSONB NOT NULL,
  priority INTEGER NOT NULL DEFAULT 3,
  delay_ms INTEGER NOT NULL DEFAULT 0 CHECK (delay_ms >= 0),
  status VARCHAR(24) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','dispatching','queued','blocked_billing','sent','blocked_quota','skipped','retrying','failed')),
  queue_generation INTEGER NOT NULL DEFAULT 0 CHECK (queue_generation >= 0),
  dispatch_attempts INTEGER NOT NULL DEFAULT 0 CHECK (dispatch_attempts >= 0),
  dispatch_locked_at TIMESTAMPTZ,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  queued_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_outbox_dispatch
  ON whatsapp_job_outbox(status, available_at, created_at)
  WHERE status IN ('pending','dispatching');

CREATE INDEX IF NOT EXISTS idx_whatsapp_outbox_recovery
  ON whatsapp_job_outbox(status, updated_at)
  WHERE status IN ('queued','blocked_billing','retrying');

CREATE INDEX IF NOT EXISTS idx_whatsapp_outbox_appointment
  ON whatsapp_job_outbox(tenant_id, (payload->>'appointmentId'), created_at DESC)
  WHERE payload ? 'appointmentId';

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS whatsapp_webhook_updated_at TIMESTAMPTZ;

-- Receipts can arrive before the worker has persisted the API response. Keep
-- the newest provider status briefly so the eventual outbound log is accurate.
CREATE TABLE IF NOT EXISTS whatsapp_provider_message_updates (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider_message_id VARCHAR(120) NOT NULL,
  status VARCHAR(24) NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, provider_message_id)
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_provider_updates_updated
  ON whatsapp_provider_message_updates(updated_at);

-- A retried BullMQ job must reuse its quota reservation instead of consuming
-- another slot or leaking a reservation after a worker restart.
CREATE TABLE IF NOT EXISTS whatsapp_quota_reservations (
  reservation_key TEXT PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  cycle_id UUID NOT NULL REFERENCES whatsapp_message_cycles(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL CHECK (status IN ('reserved','committed','released')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_quota_reservations_cycle
  ON whatsapp_quota_reservations(cycle_id,status);

-- Source: 061_whatsapp_plan_quotas.sql
-- Aumenta moderadamente as cotas dos planos com equipe.
-- Essencial permanece em 300; Profissional sobe para 1.250 e Equipe para 3.750.
INSERT INTO whatsapp_plans(code,name,monthly_message_limit) VALUES
  ('essencial','Essencial',300),
  ('profissional','Profissional',1250),
  ('equipe','Equipe',3750)
ON CONFLICT (code) DO UPDATE
  SET name = EXCLUDED.name,
      monthly_message_limit = EXCLUDED.monthly_message_limit,
      updated_at = now();

-- Atualiza a cota do ciclo corrente sem zerar o consumo já realizado.
-- O teste grátis continua limitado a 100 mensagens.
WITH current_cycles AS (
  SELECT DISTINCT ON (tenant_id) id, tenant_id
    FROM whatsapp_message_cycles
   WHERE cycle_ends_at > NOW()
   ORDER BY tenant_id, cycle_started_at DESC
)
UPDATE whatsapp_message_cycles c
   SET plan_code = t.plan,
       limit_messages = CASE
         WHEN t.subscription_status = 'trialing' THEN LEAST(p.monthly_message_limit, 100)
         ELSE p.monthly_message_limit
       END,
       warning_80_sent_at = NULL,
       warning_100_sent_at = NULL,
       updated_at = NOW()
  FROM current_cycles cc
  JOIN tenants t ON t.id = cc.tenant_id
  JOIN whatsapp_plans p ON p.code = t.plan
 WHERE c.id = cc.id;

-- Source: 062_club_customer_password_recovery.sql
ALTER TABLE club_customer_accounts
  ADD COLUMN IF NOT EXISTS temporary_password_hash text,
  ADD COLUMN IF NOT EXISTS temporary_password_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

ALTER TABLE club_customer_accounts
  DROP CONSTRAINT IF EXISTS club_customer_temporary_password_pair_check;
ALTER TABLE club_customer_accounts
  ADD CONSTRAINT club_customer_temporary_password_pair_check CHECK (
    (temporary_password_hash IS NULL AND temporary_password_expires_at IS NULL)
    OR (temporary_password_hash IS NOT NULL AND temporary_password_expires_at IS NOT NULL)
  );

-- Source: 063_tenant_gallery.sql
CREATE TABLE IF NOT EXISTS tenant_gallery_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  image_webp bytea NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 100000),
  position smallint NOT NULL CHECK (position BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, position)
);

CREATE INDEX IF NOT EXISTS idx_tenant_gallery_public_order
  ON tenant_gallery_images (tenant_id, position, id);

-- Source: 063_whatsapp_consent_management_copy.sql
-- Atualiza somente mensagens padrão ainda intactas para informar como revogar
-- a preferência. Templates personalizados por estabelecimento são preservados.

UPDATE whatsapp_message_templates
   SET template = $new$Olá {{nome}}! 😊 Seu agendamento na *{{estabelecimento}}* está confirmado.

📌 *Serviço:* {{servico}}
💈 *Profissional:* {{profissional}}
📅 *Data:* {{data}}
⏰ *Horário:* {{hora}}
💰 *Valor:* {{valor}}

🔗 Para consultar, reagendar ou cancelar:
{{link}}

Para parar de receber mensagens deste estabelecimento, abra o link e altere sua preferência.$new$,
       updated_at = NOW()
 WHERE message_type = 'confirmation'
   AND (replace(template, chr(92) || 'n', chr(10)) = $old$Olá {{nome}}! 😊 Seu agendamento na *{{estabelecimento}}* está confirmado.

📌 *Serviço:* {{servico}}
💈 *Profissional:* {{profissional}}
📅 *Data:* {{data}}
⏰ *Horário:* {{hora}}
💰 *Valor:* {{valor}}

🔗 Para reagendar ou cancelar:
{{link}}$old$);

UPDATE whatsapp_message_templates
   SET template = $new$Olá {{nome}}! 👋 Este é um lembrete de que você tem um atendimento amanhã na *{{estabelecimento}}*.

📌 *Serviço:* {{servico}}
💈 *Profissional:* {{profissional}}
📅 *Data:* {{data}}
⏰ *Horário:* {{hora}}

🔗 Para consultar, reagendar ou cancelar:
{{link}}

1 - Confirmar
2 - Reagendar
3 - Cancelar

Para parar de receber mensagens deste estabelecimento, abra o link e altere sua preferência.$new$,
       updated_at = NOW()
 WHERE message_type = 'reminder_24h'
   AND replace(template, chr(92) || 'n', chr(10)) = $old$Olá {{nome}}! 👋 Este é um lembrete de que você tem um atendimento amanhã na *{{estabelecimento}}*.

📌 *Serviço:* {{servico}}
💈 *Profissional:* {{profissional}}
📅 *Data:* {{data}}
⏰ *Horário:* {{hora}}

🔗 Para reagendar ou cancelar:
{{link}}

1 - Confirmar
2 - Reagendar
3 - Cancelar$old$;

UPDATE whatsapp_message_templates
   SET template = $new$Olá {{nome}}! 👋 Lembrando que você tem um atendimento marcado na *{{estabelecimento}}*.

📌 *Serviço:* {{servico}}
💈 *Profissional:* {{profissional}}
📅 *Data:* {{data}}
⏰ *Horário:* {{hora}}

🔗 Para consultar, reagendar ou cancelar:
{{link}}

1 - Confirmar
2 - Reagendar
3 - Cancelar

Para parar de receber mensagens deste estabelecimento, abra o link e altere sua preferência.$new$,
       updated_at = NOW()
 WHERE message_type = 'reminder'
   AND replace(template, chr(92) || 'n', chr(10)) = $old$Olá {{nome}}! 👋 Lembrando que você tem um atendimento marcado na *{{estabelecimento}}*.

📌 *Serviço:* {{servico}}
💈 *Profissional:* {{profissional}}
📅 *Data:* {{data}}
⏰ *Horário:* {{hora}}

🔗 Para reagendar ou cancelar:
{{link}}

1 - Confirmar
2 - Reagendar
3 - Cancelar$old$;

-- Source: 064_default_message_consent_opt_out.sql
-- A preferência de mensagens nunca deve ser presumida para novos registros.
-- Registros existentes não são alterados por esta migration.
ALTER TABLE customers
  ALTER COLUMN consent_messages SET DEFAULT false;

-- Source: 064_public_booking_media.sql
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS public_cover_webp BYTEA,
  ADD COLUMN IF NOT EXISTS public_cover_size_bytes INTEGER,
  ADD COLUMN IF NOT EXISTS public_cover_updated_at TIMESTAMPTZ;

ALTER TABLE tenants
  DROP CONSTRAINT IF EXISTS tenants_public_cover_size_check;
ALTER TABLE tenants
  ADD CONSTRAINT tenants_public_cover_size_check
  CHECK (public_cover_size_bytes IS NULL OR (public_cover_size_bytes > 0 AND public_cover_size_bytes <= 500000));

ALTER TABLE services
  ADD COLUMN IF NOT EXISTS image_webp BYTEA,
  ADD COLUMN IF NOT EXISTS image_size_bytes INTEGER,
  ADD COLUMN IF NOT EXISTS image_updated_at TIMESTAMPTZ;

ALTER TABLE services
  DROP CONSTRAINT IF EXISTS services_image_size_check;
ALTER TABLE services
  ADD CONSTRAINT services_image_size_check
  CHECK (image_size_bytes IS NULL OR (image_size_bytes > 0 AND image_size_bytes <= 200000));

-- Source: 065_panel_appointment_notifications.sql
CREATE TABLE IF NOT EXISTS panel_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  CONSTRAINT panel_notifications_appointment_tenant_fk
    FOREIGN KEY (tenant_id, appointment_id)
    REFERENCES appointments (tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT panel_notifications_appointment_unique UNIQUE (tenant_id, appointment_id)
);

CREATE INDEX IF NOT EXISTS idx_panel_notifications_tenant_created
  ON panel_notifications (tenant_id, created_at DESC);

-- Source: 066_post_service_google_reviews.sql
-- Give customers a neutral Google review link after a completed appointment.
ALTER TABLE tenant_settings
  ADD COLUMN IF NOT EXISTS google_review_url TEXT;

-- Existing pending follow-ups do not have a trustworthy completion timestamp.
-- Defer them once so deploying this change cannot release a backlog at once.
UPDATE appointments
   SET post_service_due_at = NOW() + INTERVAL '24 hours'
 WHERE status = 'completed'
   AND post_service_sent = false
   AND post_service_due_at IS NOT NULL
   AND post_service_due_at <= NOW();

-- Upgrade only the stock follow-up; preserve any message customized by a tenant.
UPDATE whatsapp_message_templates
   SET template = $new$Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.

Gostaríamos de saber como foi sua experiência com *{{servico}}*. Se puder, deixe sua avaliação sincera no Google Maps:
{{avaliacao}}

Sua opinião nos ajuda a melhorar. Até a próxima!$new$,
       updated_at = NOW()
 WHERE message_type = 'post_service'
   AND (template = $old$Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.

Como foi seu atendimento de *{{servico}}*? Você gostou do serviço e tudo aconteceu como esperado? Sua opinião é muito importante para nós.

Até a próxima!$old$
     OR replace(template, chr(92) || 'n', chr(10)) = $old$Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.

Como foi seu atendimento de *{{servico}}*? Você gostou do serviço e tudo aconteceu como esperado? Sua opinião é muito importante para nós.

Até a próxima!$old$
     OR template = $older$Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.

Esperamos que tenha gostado do seu atendimento de *{{servico}}*. Até a próxima!$older$
     OR replace(template, chr(92) || 'n', chr(10)) = $older$Olá {{nome}}! 😊 Obrigado por escolher a *{{estabelecimento}}*.

Esperamos que tenha gostado do seu atendimento de *{{servico}}*. Até a próxima!$older$);

-- Source: 067_post_service_delay_by_plan.sql
-- The review request is available in every plan; only higher plans can change its delay.
ALTER TABLE tenant_settings
  ADD COLUMN IF NOT EXISTS post_service_delay_hours INTEGER NOT NULL DEFAULT 24
    CHECK (post_service_delay_hours BETWEEN 1 AND 168);

-- Source: 068_public_google_review_prompt.sql
ALTER TABLE tenant_settings
  ADD COLUMN IF NOT EXISTS google_review_prompt_enabled BOOLEAN NOT NULL DEFAULT FALSE;

-- Source: 069_club_customer_legal_acceptances.sql
-- Preserve versioned evidence that club customers accepted the legal documents.
CREATE TABLE IF NOT EXISTS club_customer_legal_acceptances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES club_customer_accounts(id) ON DELETE CASCADE,
  terms_version VARCHAR(20) NOT NULL,
  privacy_version VARCHAR(20) NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ip_hash VARCHAR(64),
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS idx_club_customer_legal_acceptances_account
  ON club_customer_legal_acceptances(account_id, accepted_at DESC);

CREATE INDEX IF NOT EXISTS idx_club_customer_legal_acceptances_versions
  ON club_customer_legal_acceptances(terms_version, privacy_version);

-- Source: 070_admin_promotional_access.sql
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS promotional_access_until timestamptz;

CREATE TABLE IF NOT EXISTS admin_action_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  action varchar(50) NOT NULL,
  previous_state jsonb NOT NULL,
  new_state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_action_log_tenant_created_idx
  ON admin_action_log(tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS tenants_promotional_access_until_idx
  ON tenants(promotional_access_until) WHERE promotional_access_until IS NOT NULL;

-- Source: 071_normalize_whatsapp_template_line_breaks.sql
-- Normalize literal newline escapes left by historical PostgreSQL templates.
-- These replacements preserve message text while restoring intended line breaks.
UPDATE whatsapp_message_templates
   SET template = replace(
     replace(
       replace(template, chr(92) || 'r' || chr(92) || 'n', chr(10)),
       chr(92) || 'n', chr(10)
     ),
     chr(92) || 'r', chr(10)
   ),
       updated_at = NOW()
 WHERE position(chr(92) || 'n' IN template) > 0
    OR position(chr(92) || 'r' IN template) > 0;

UPDATE whatsapp_reengagement_settings
   SET message_template = replace(
     replace(
       replace(message_template, chr(92) || 'r' || chr(92) || 'n', chr(10)),
       chr(92) || 'n', chr(10)
     ),
     chr(92) || 'r', chr(10)
   ),
       updated_at = NOW()
 WHERE position(chr(92) || 'n' IN message_template) > 0
    OR position(chr(92) || 'r' IN message_template) > 0;

-- Source: 072_whatsapp_lid_mapping.sql
-- LIDs are opaque WhatsApp identifiers. Only a provider-observed phone JID
-- from the same instance may establish a mapping.
CREATE TABLE IF NOT EXISTS whatsapp_lid_phone_mappings (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lid VARCHAR(32) NOT NULL,
  phone VARCHAR(15) NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (tenant_id, lid),
  CHECK (lid ~ '^[0-9]{8,20}@lid$'),
  CHECK (phone ~ '^55[0-9]{10,11}$')
);

ALTER TABLE whatsapp_inbound_events
  ADD COLUMN IF NOT EXISTS outcome VARCHAR(64);

-- Source: 073_ai_analysis_reports.sql
CREATE TABLE IF NOT EXISTS ai_analysis_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_by UUID REFERENCES account_users(id) ON DELETE SET NULL,
  status VARCHAR(12) NOT NULL CHECK (status IN ('pending', 'complete', 'failed')),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  timezone VARCHAR(50) NOT NULL,
  model VARCHAR(100),
  snapshot JSONB,
  analysis JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CHECK (period_end >= period_start)
);

CREATE UNIQUE INDEX IF NOT EXISTS ai_analysis_one_pending_per_tenant
  ON ai_analysis_reports(tenant_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS ai_analysis_reports_history
  ON ai_analysis_reports(tenant_id, created_at DESC) WHERE status = 'complete';

-- Source: 074_ai_analysis_monthly_billing.sql
-- Preparação para relatórios de IA. As rotas de geração e compra permanecem indisponíveis.
CREATE TABLE ai_analysis_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  month_key CHAR(7) NOT NULL CHECK (month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  checkout_key VARCHAR(128) NOT NULL,
  provider VARCHAR(16) NOT NULL CHECK (provider = 'asaas'),
  provider_payment_id VARCHAR(150) UNIQUE,
  status VARCHAR(16) NOT NULL CHECK (status IN ('pending','paid','reserved','consumed','refunded','failed')),
  invoice_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, checkout_key)
);
CREATE INDEX ai_analysis_purchases_available ON ai_analysis_purchases (tenant_id, month_key, created_at)
  WHERE status = 'paid';

ALTER TABLE ai_analysis_reports
  ADD COLUMN month_key CHAR(7),
  ADD COLUMN source VARCHAR(8) CHECK (source IN ('free','paid')),
  ADD COLUMN purchase_id UUID,
  ADD COLUMN prompt_version VARCHAR(32),
  ADD COLUMN input_tokens INTEGER CHECK (input_tokens >= 0),
  ADD COLUMN output_tokens INTEGER CHECK (output_tokens >= 0);
ALTER TABLE ai_analysis_reports ADD CONSTRAINT ai_analysis_report_purchase_tenant
  FOREIGN KEY (tenant_id, purchase_id) REFERENCES ai_analysis_purchases (tenant_id, id);
ALTER TABLE ai_analysis_reports ADD CONSTRAINT ai_analysis_report_source_consistent
  CHECK (source IS NULL OR (month_key IS NOT NULL AND
    ((source = 'free' AND purchase_id IS NULL) OR (source = 'paid' AND purchase_id IS NOT NULL))));
CREATE UNIQUE INDEX ai_analysis_one_free_per_month ON ai_analysis_reports (tenant_id, month_key)
  WHERE source = 'free' AND status IN ('pending','complete');
CREATE UNIQUE INDEX ai_analysis_one_report_per_purchase ON ai_analysis_reports (purchase_id)
  WHERE purchase_id IS NOT NULL AND status IN ('pending','complete');

-- Source: 075_ai_analysis_tiers.sql
-- Preserve historical reports: NULL report_type means legacy format.
ALTER TABLE ai_analysis_reports ADD COLUMN report_type VARCHAR(8)
  CHECK (report_type IN ('simple','full'));

CREATE INDEX ai_analysis_reports_tier_history
  ON ai_analysis_reports(tenant_id, report_type, created_at DESC)
  WHERE status='complete';

-- Source: 076_ai_analysis_full_trial.sql
-- A cortesia mensal da análise completa é independente da franquia simples.
ALTER TABLE ai_analysis_reports DROP CONSTRAINT ai_analysis_reports_source_check;
ALTER TABLE ai_analysis_reports ADD CONSTRAINT ai_analysis_report_source_check
  CHECK (source IN ('free','free_full','paid'));
ALTER TABLE ai_analysis_reports DROP CONSTRAINT ai_analysis_report_source_consistent;
ALTER TABLE ai_analysis_reports ADD CONSTRAINT ai_analysis_report_source_consistent
  CHECK (source IS NULL OR (month_key IS NOT NULL AND
    ((source IN ('free','free_full') AND purchase_id IS NULL) OR
     (source = 'paid' AND purchase_id IS NOT NULL))));
CREATE UNIQUE INDEX ai_analysis_one_free_full_per_month
  ON ai_analysis_reports (tenant_id, month_key)
  WHERE source = 'free_full' AND status IN ('pending','complete');

-- Source: 077_ai_analysis_full_trial_source_length.sql
-- 076 incluiu free_full; ampliar a coluna antes de gravar relatórios de cortesia.
ALTER TABLE ai_analysis_reports ALTER COLUMN source TYPE VARCHAR(16);

-- Source: 078_ai_analysis_full_paid_only.sql
-- A análise completa é sempre paga. Relatórios de cortesia já gerados permanecem
-- legíveis, mas nenhuma nova linha pode usar a origem 'free_full'.
UPDATE ai_analysis_reports SET status='failed' WHERE source='free_full' AND status='pending';
ALTER TABLE ai_analysis_reports ADD CONSTRAINT ai_analysis_no_new_free_full
  CHECK (source IS DISTINCT FROM 'free_full') NOT VALID;

-- Source: 079_ai_analysis_mercadopago_pix.sql
-- Compras antigas Asaas continuam válidas e legíveis.
ALTER TABLE ai_analysis_purchases DROP CONSTRAINT ai_analysis_purchases_provider_check;
ALTER TABLE ai_analysis_purchases ADD CONSTRAINT ai_analysis_purchases_provider_check
  CHECK (provider IN ('asaas', 'mercadopago'));
ALTER TABLE ai_analysis_purchases ADD COLUMN pix_code TEXT;
ALTER TABLE ai_analysis_purchases ADD COLUMN pix_qr_base64 TEXT;
ALTER TABLE ai_analysis_purchases ADD COLUMN next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE ai_analysis_purchases ADD COLUMN generation_attempts INTEGER NOT NULL DEFAULT 0 CHECK (generation_attempts >= 0);
CREATE INDEX ai_analysis_mp_generation_pending
  ON ai_analysis_purchases(next_attempt_at, created_at)
  WHERE provider='mercadopago' AND status='paid';

-- Source: 079_customer_reminder_preference.sql
-- Preferência individual sem alterar os lembretes já agendados.
ALTER TABLE appointments
  ADD COLUMN reminder_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN reminder_offset_minutes integer,
  ADD COLUMN reminder_channel varchar(16) NOT NULL DEFAULT 'whatsapp',
  ADD COLUMN reminder_push_attempted_at timestamptz,
  ADD COLUMN reminder_push_sent_at timestamptz;

ALTER TABLE appointments ADD CONSTRAINT appointments_reminder_offset_valid
  CHECK (reminder_offset_minutes IS NULL OR reminder_offset_minutes IN (30, 60, 120, 1440));
ALTER TABLE appointments ADD CONSTRAINT appointments_reminder_channel_valid
  CHECK (reminder_channel IN ('whatsapp', 'calendar'));

CREATE INDEX appointments_due_customer_reminders_idx
  ON appointments (reminder_due_at)
  WHERE status = 'confirmed' AND reminder_enabled AND NOT reminder_sent AND reminder_due_at IS NOT NULL;

CREATE TABLE appointment_push_subscriptions (
  tenant_id uuid NOT NULL,
  appointment_id uuid NOT NULL,
  subscription_ciphertext text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, appointment_id),
  FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX appointments_due_push_idx ON appointments (start_at)
  WHERE status='confirmed' AND reminder_enabled AND reminder_push_attempted_at IS NULL;

-- Source: 080_appointment_history_retention.sql
-- Retém o histórico de agendamentos consultável por 120 dias.
ALTER TABLE appointments
  ADD COLUMN IF NOT EXISTS history_expires_at TIMESTAMPTZ;

UPDATE appointments
   SET history_expires_at = COALESCE(created_at, NOW()) + INTERVAL '120 days'
 WHERE history_expires_at IS NULL;

ALTER TABLE appointments
  ALTER COLUMN history_expires_at SET DEFAULT (NOW() + INTERVAL '120 days'),
  ALTER COLUMN history_expires_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS appointments_history_retention_idx
  ON appointments (tenant_id, history_expires_at, start_at DESC);

-- Source: 081_prevent_booking_trigger_recursion.sql
-- Evita que a limpeza de holds expirados dentro dos triggers dispare a si mesma.
CREATE OR REPLACE FUNCTION prevent_appointment_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  conflict_id UUID;
  new_key TEXT;
  old_key TEXT;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    old_key := 'booking:' || OLD.tenant_id::text || ':' || OLD.professional_id::text;
    new_key := 'booking:' || NEW.tenant_id::text || ':' || NEW.professional_id::text;
    IF old_key < new_key THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(old_key, 0));
      IF old_key <> new_key THEN PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0)); END IF;
    ELSE
      PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0));
      IF old_key <> new_key THEN PERFORM pg_advisory_xact_lock(hashtextextended(old_key, 0)); END IF;
    END IF;
  ELSE
    new_key := 'booking:' || NEW.tenant_id::text || ':' || NEW.professional_id::text;
    PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0));
  END IF;

  UPDATE appointments
     SET status = 'expired', hold_expires_at = NULL, updated_at = NOW()
   WHERE tenant_id = NEW.tenant_id AND professional_id = NEW.professional_id
     AND status = 'hold' AND hold_expires_at IS NOT NULL AND hold_expires_at <= NOW();

  IF NEW.status IN ('hold', 'confirmed') THEN
    IF EXISTS (
      SELECT 1 FROM time_off t
       WHERE t.tenant_id = NEW.tenant_id AND t.professional_id = NEW.professional_id
         AND t.start_at < NEW.end_at AND t.end_at > NEW.start_at
    ) THEN
      RAISE EXCEPTION 'O profissional está indisponível neste período.' USING ERRCODE = '23P01';
    END IF;

    SELECT a.id INTO conflict_id FROM appointments a
     WHERE a.tenant_id = NEW.tenant_id AND a.professional_id = NEW.professional_id
       AND a.id <> NEW.id AND a.status IN ('hold', 'confirmed')
       AND (a.status <> 'hold' OR a.hold_expires_at > NOW()) AND a.during && NEW.during
     LIMIT 1;
    IF conflict_id IS NOT NULL THEN
      RAISE EXCEPTION 'Horário já ocupado para este profissional (appointment %).', conflict_id USING ERRCODE = '23P01';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_one_active_hold_per_actor()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  active_holds INTEGER;
  lock_key TEXT;
BEGIN
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW;
  END IF;
  IF NEW.status <> 'hold' OR NEW.hold_actor_id IS NULL OR NEW.hold_expires_at <= NOW() THEN RETURN NEW; END IF;
  lock_key := 'hold-actor:' || NEW.tenant_id::text || ':' || NEW.hold_actor_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(lock_key, 0));
  UPDATE appointments
     SET status = 'expired', hold_expires_at = NULL, updated_at = NOW()
   WHERE tenant_id = NEW.tenant_id AND hold_actor_id = NEW.hold_actor_id
     AND status = 'hold' AND hold_expires_at <= NOW();
  SELECT COUNT(*) INTO active_holds FROM appointments
   WHERE tenant_id = NEW.tenant_id AND hold_actor_id = NEW.hold_actor_id
     AND status = 'hold' AND hold_expires_at > NOW() AND id <> NEW.id;
  IF active_holds >= 1 THEN
    RAISE EXCEPTION 'Este visitante já possui um horário temporariamente reservado.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- Source: 082_remove_booking_trigger_side_effects.sql
-- Triggers de integridade não devem atualizar outras linhas durante INSERT/UPDATE.
-- A expiração de holds é feita pelo fluxo de criação e pelos workers.
CREATE OR REPLACE FUNCTION prevent_appointment_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  conflict_id UUID;
  new_key TEXT;
  old_key TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    old_key := 'booking:' || OLD.tenant_id::text || ':' || OLD.professional_id::text;
    new_key := 'booking:' || NEW.tenant_id::text || ':' || NEW.professional_id::text;
    IF old_key < new_key THEN
      PERFORM pg_advisory_xact_lock(hashtextextended(old_key, 0));
      IF old_key <> new_key THEN PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0)); END IF;
    ELSE
      PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0));
      IF old_key <> new_key THEN PERFORM pg_advisory_xact_lock(hashtextextended(old_key, 0)); END IF;
    END IF;
  ELSE
    new_key := 'booking:' || NEW.tenant_id::text || ':' || NEW.professional_id::text;
    PERFORM pg_advisory_xact_lock(hashtextextended(new_key, 0));
  END IF;

  IF NEW.status IN ('hold', 'confirmed') THEN
    IF EXISTS (
      SELECT 1 FROM time_off t
       WHERE t.tenant_id = NEW.tenant_id AND t.professional_id = NEW.professional_id
         AND t.start_at < NEW.end_at AND t.end_at > NEW.start_at
    ) THEN
      RAISE EXCEPTION 'O profissional está indisponível neste período.' USING ERRCODE = '23P01';
    END IF;
    SELECT a.id INTO conflict_id FROM appointments a
     WHERE a.tenant_id = NEW.tenant_id AND a.professional_id = NEW.professional_id
       AND a.id <> NEW.id AND a.status IN ('hold', 'confirmed')
       AND (a.status <> 'hold' OR a.hold_expires_at > NOW()) AND a.during && NEW.during
     LIMIT 1;
    IF conflict_id IS NOT NULL THEN
      RAISE EXCEPTION 'Horário já ocupado para este profissional (appointment %).', conflict_id USING ERRCODE = '23P01';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_one_active_hold_per_actor()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  active_holds INTEGER;
  lock_key TEXT;
BEGIN
  IF NEW.status <> 'hold' OR NEW.hold_actor_id IS NULL OR NEW.hold_expires_at <= NOW() THEN RETURN NEW; END IF;
  lock_key := 'hold-actor:' || NEW.tenant_id::text || ':' || NEW.hold_actor_id;
  PERFORM pg_advisory_xact_lock(hashtextextended(lock_key, 0));
  SELECT COUNT(*) INTO active_holds FROM appointments
   WHERE tenant_id = NEW.tenant_id AND hold_actor_id = NEW.hold_actor_id
     AND status = 'hold' AND hold_expires_at > NOW() AND id <> NEW.id;
  IF active_holds >= 1 THEN
    RAISE EXCEPTION 'Este visitante já possui um horário temporariamente reservado.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- Source: 083_annual_billing_cycle.sql
-- Ciclo financeiro separado do ciclo mensal de cotas do WhatsApp.
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS billing_cycle varchar(10) NOT NULL DEFAULT 'monthly'
    CHECK (billing_cycle IN ('monthly','annual')),
  ADD COLUMN IF NOT EXISTS billing_cycle_preference varchar(10) NOT NULL DEFAULT 'annual'
    CHECK (billing_cycle_preference IN ('monthly','annual')),
  ADD COLUMN IF NOT EXISTS pending_billing_cycle varchar(10)
    CHECK (pending_billing_cycle IS NULL OR pending_billing_cycle IN ('monthly','annual'));

CREATE TABLE IF NOT EXISTS billing_charge_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  provider_payment_id varchar(150) NOT NULL UNIQUE,
  plan varchar(20) NOT NULL CHECK (plan IN ('essencial','profissional','equipe')),
  billing_cycle varchar(10) NOT NULL CHECK (billing_cycle IN ('monthly','annual')),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS billing_charge_periods_tenant
  ON billing_charge_periods(tenant_id, created_at DESC);

-- Source: 084_whatsapp_ai_chatbot.sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS chatbot_settings (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  assistant_name varchar(80) NOT NULL DEFAULT 'Atendente',
  conversation_style varchar(24) NOT NULL DEFAULT 'acolhedor'
    CHECK (conversation_style IN ('direto','acolhedor','formal')),
  audience_notes varchar(500) NOT NULL DEFAULT '',
  average_ticket integer CHECK (average_ticket IS NULL OR average_ticket BETWEEN 0 AND 1000000),
  welcome_message varchar(500) NOT NULL DEFAULT 'Olá! Como posso ajudar com seu atendimento?',
  handoff_message varchar(500) NOT NULL DEFAULT 'Vou encaminhar você para o atendimento do estabelecimento.',
  memory_retention_days smallint NOT NULL DEFAULT 30 CHECK (memory_retention_days BETWEEN 1 AND 180),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chatbot_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contact varchar(20) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'bot' CHECK (status IN ('bot','human','closed')),
  pending_action jsonb,
  last_interaction_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, contact),
  UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS chatbot_messages (
  id bigserial PRIMARY KEY,
  tenant_id uuid NOT NULL,
  conversation_id uuid NOT NULL,
  provider_event_id varchar(120),
  role varchar(12) NOT NULL CHECK (role IN ('user','assistant','human','system')),
  content text NOT NULL CHECK (char_length(content) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, conversation_id) REFERENCES chatbot_conversations(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, provider_event_id)
);

CREATE INDEX IF NOT EXISTS chatbot_messages_history_idx
  ON chatbot_messages (tenant_id, conversation_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS chatbot_conversations_retention_idx
  ON chatbot_conversations (tenant_id, last_interaction_at);

CREATE TABLE IF NOT EXISTS chatbot_knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source_key varchar(160) NOT NULL,
  chunk_index smallint NOT NULL DEFAULT 0,
  title varchar(240) NOT NULL,
  content text NOT NULL CHECK (char_length(content) <= 12000),
  content_hash char(64) NOT NULL,
  embedding_model varchar(80) NOT NULL,
  embedding vector(768) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_key, chunk_index)
);

CREATE INDEX IF NOT EXISTS chatbot_knowledge_tenant_idx ON chatbot_knowledge_chunks (tenant_id);
CREATE INDEX IF NOT EXISTS chatbot_knowledge_embedding_idx
  ON chatbot_knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS chatbot_rate_limits (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  contact varchar(20) NOT NULL,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count >= 0),
  PRIMARY KEY (tenant_id, contact)
);

-- Source: 085_chatbot_knowledge_sync_state.sql
ALTER TABLE chatbot_settings
  ADD COLUMN IF NOT EXISTS knowledge_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS knowledge_attempted_at timestamptz;

-- Source: 086_chatbot_offered_slots.sql
ALTER TABLE chatbot_conversations
  ADD COLUMN IF NOT EXISTS offered_slots jsonb;

-- Source: 087_normalize_saas_billing_cycle.sql
-- Migration 031 stored uppercase provider cycles; migration 083 introduced
-- lowercase application cycles without replacing the existing column check.
ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_billing_cycle_check;

UPDATE tenants
SET billing_cycle = CASE billing_cycle
  WHEN 'MONTHLY' THEN 'monthly'
  WHEN 'YEARLY' THEN 'annual'
  ELSE billing_cycle
END
WHERE billing_cycle IN ('MONTHLY', 'YEARLY');

ALTER TABLE tenants
  ALTER COLUMN billing_cycle SET DEFAULT 'monthly',
  ADD CONSTRAINT tenants_billing_cycle_check
    CHECK (billing_cycle IN ('monthly', 'annual'));
