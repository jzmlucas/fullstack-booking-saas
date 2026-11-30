export async function normalizeLegacyBillingCycle(client) {
  const column = await client.query(`SELECT column_default FROM information_schema.columns
    WHERE table_schema='public' AND table_name='tenants' AND column_name='billing_cycle'`);
  if (!column.rows.length) throw new Error('Schema legado incompleto; coluna ausente: tenants.billing_cycle');
  const constraint = await client.query(`SELECT pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
    WHERE c.conrelid='public.tenants'::regclass AND c.conname='tenants_billing_cycle_check'`);
  const normalized = column.rows[0].column_default?.includes('monthly')
    && constraint.rows[0]?.definition?.includes('monthly')
    && constraint.rows[0]?.definition?.includes('annual');
  const definition = constraint.rows[0]?.definition;
  if (definition && !(definition.includes('MONTHLY') && definition.includes('YEARLY'))
      && !(definition.includes('monthly') && definition.includes('annual'))) {
    throw new Error('Schema legado contém restrição billing_cycle desconhecida; reconciliação interrompida.');
  }
  const unsupported = await client.query(`SELECT count(*)::int AS count FROM tenants
    WHERE billing_cycle IS NULL OR billing_cycle NOT IN ('MONTHLY','YEARLY','monthly','annual')`);
  if (unsupported.rows[0].count > 0) {
    throw new Error('Schema legado contém billing_cycle desconhecido; reconciliação interrompida.');
  }
  const uppercase = await client.query(`SELECT count(*)::int AS count FROM tenants
    WHERE billing_cycle IN ('MONTHLY','YEARLY')`);
  if (normalized && uppercase.rows[0].count === 0) return;

  // Historical migration 087 was folded into the baseline. Apply its data
  // normalization before recording that baseline as already present.
  await client.query('ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_billing_cycle_check');
  await client.query(`UPDATE tenants SET billing_cycle = CASE billing_cycle
    WHEN 'MONTHLY' THEN 'monthly' WHEN 'YEARLY' THEN 'annual' ELSE billing_cycle END
    WHERE billing_cycle IN ('MONTHLY','YEARLY')`);
  await client.query(`ALTER TABLE tenants ALTER COLUMN billing_cycle SET DEFAULT 'monthly',
    ADD CONSTRAINT tenants_billing_cycle_check CHECK (billing_cycle IN ('monthly','annual'))`);
}
