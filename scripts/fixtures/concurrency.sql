\set ON_ERROR_STOP on

BEGIN;

DO $$
DECLARE
    v_tenant_id UUID;
    v_professional_id UUID;
    v_service_id UUID;
BEGIN
    -- Impede executar a fixture no banco principal.
    IF current_database() <> 'folhaagenda_integration_test' THEN
        RAISE EXCEPTION
            'Fixture proibida no banco: %',
            current_database();
    END IF;

    -- Evita criar registros duplicados.
    IF EXISTS (
        SELECT 1
        FROM tenants
        WHERE slug = 'fixture-concurrency'
    ) THEN
        RAISE NOTICE 'Fixture de concorrência já existe.';
        RETURN;
    END IF;

    -- Deixe o trigger provisionar a primeira conta junto com o tenant.
    -- Informar account_id aqui faria o trigger classificá-lo como unidade
    -- adicional e suspender a assinatura de teste.
    INSERT INTO tenants (
        slug,
        name,
        plan,
        subscription_status,
        trial_ends_at
    )
    VALUES (
        'fixture-concurrency',
        'Estabelecimento Teste Concorrência',
        'profissional',
        'trialing',
        NOW() + INTERVAL '14 days'
    )
    RETURNING id INTO v_tenant_id;

    -- Profissional fictício.
    INSERT INTO professionals (
        tenant_id,
        name,
        is_active
    )
    VALUES (
        v_tenant_id,
        'Profissional Teste',
        TRUE
    )
    RETURNING id INTO v_professional_id;

    -- Serviço fictício.
    INSERT INTO services (
        tenant_id,
        name,
        duration_minutes,
        price_cents,
        is_active
    )
    VALUES (
        v_tenant_id,
        'Serviço Teste Concorrência',
        30,
        5000,
        TRUE
    )
    RETURNING id INTO v_service_id;

    -- Vínculo entre profissional e serviço.
    INSERT INTO professional_services (
        tenant_id,
        professional_id,
        service_id
    )
    VALUES (
        v_tenant_id,
        v_professional_id,
        v_service_id
    );

    RAISE NOTICE 'Fixture de concorrência criada com sucesso.';
END $$;

COMMIT;
