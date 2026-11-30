\set ON_ERROR_STOP on
BEGIN;
DO $$
DECLARE v_tenant uuid; v_prof uuid; v_service uuid; v_account uuid;
BEGIN
 IF current_database() <> 'folhaagenda_integration_test' THEN
  RAISE EXCEPTION 'E2E fixture must run on isolated integration database';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM tenants WHERE slug = 'fixture-concurrency-valid') THEN
  INSERT INTO tenants (slug, name, plan, subscription_status, trial_ends_at)
  VALUES ('fixture-concurrency-valid', 'Teste de Concorrência', 'profissional', 'trialing', now() + interval '14 days') RETURNING id INTO v_tenant;
  INSERT INTO professionals (tenant_id, name, is_active) VALUES (v_tenant, 'Profissional Concorrência', true) RETURNING id INTO v_prof;
  INSERT INTO services (tenant_id, name, duration_minutes, price_cents, is_active) VALUES (v_tenant, 'Serviço Concorrência', 30, 5000, true) RETURNING id INTO v_service;
  INSERT INTO professional_services (tenant_id, professional_id, service_id) VALUES (v_tenant, v_prof, v_service);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM tenants WHERE slug = 'fixture-concurrency') THEN
  INSERT INTO accounts DEFAULT VALUES RETURNING id INTO v_account;
  INSERT INTO tenants (account_id, slug, name, plan, subscription_status, trial_ends_at)
  VALUES (v_account, 'fixture-concurrency', 'Estabelecimento Teste Concorrência', 'profissional', 'trialing', now() + interval '14 days');
 END IF;
 IF NOT EXISTS (SELECT 1 FROM tenants WHERE slug = 'fixture-concurrency-valid' AND subscription_status IN ('trialing','active')) THEN
  RAISE EXCEPTION 'Valid E2E tenant is not active; inspect billing triggers and fixture state';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM tenants WHERE slug = 'fixture-concurrency' AND subscription_status = 'suspended') THEN
  RAISE EXCEPTION 'Suspended E2E tenant has unexpected status';
 END IF;
END $$;
COMMIT;
