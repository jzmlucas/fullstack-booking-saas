import assert from 'node:assert/strict';
import { normalizeLegacyBillingCycle } from './normalize-legacy-billing-cycle.mjs';

function clientFor({ column = "'MONTHLY'::character varying", definition = "CHECK (((billing_cycle)::text = ANY ((ARRAY['MONTHLY'::character varying, 'YEARLY'::character varying])::text[])))", unsupported = 0, uppercase = 1 } = {}) {
  const queries = [];
  return {
    queries,
    async query(sql) {
      queries.push(sql);
      if (sql.includes('SELECT column_default')) return { rows: [{ column_default: column }] };
      if (sql.includes('SELECT pg_get_constraintdef')) return { rows: definition ? [{ definition }] : [] };
      if (sql.includes('billing_cycle IS NULL')) return { rows: [{ count: unsupported }] };
      if (sql.includes("billing_cycle IN ('MONTHLY','YEARLY')") && sql.includes('SELECT count')) return { rows: [{ count: uppercase }] };
      return { rows: [] };
    },
  };
}

const legacy = clientFor();
await normalizeLegacyBillingCycle(legacy);
assert.equal(legacy.queries.filter((sql) => sql.startsWith('ALTER TABLE tenants')).length, 2);
assert.ok(legacy.queries.some((sql) => sql.includes("WHEN 'YEARLY' THEN 'annual'")));

const current = clientFor({ column: "'monthly'::character varying", definition: "CHECK (billing_cycle IN ('monthly', 'annual'))", uppercase: 0 });
await normalizeLegacyBillingCycle(current);
assert.ok(!current.queries.some((sql) => sql.startsWith('ALTER TABLE tenants')));

const invalid = clientFor({ unsupported: 1 });
await assert.rejects(normalizeLegacyBillingCycle(invalid), /desconhecido/);
assert.ok(!invalid.queries.some((sql) => sql.startsWith('ALTER TABLE tenants')));
console.log('Legacy billing cycle normalization: PASS');
