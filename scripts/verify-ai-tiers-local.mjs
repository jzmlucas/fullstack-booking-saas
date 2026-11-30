import assert from "node:assert/strict";
import { Pool } from "pg";

const url = new URL(process.env.DATABASE_URL || "postgres://localhost/invalid");
assert.equal(process.env.NODE_ENV, "development");
assert.equal(url.hostname, "postgres");
assert.equal(url.pathname, "/folhaagenda_local");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await db.connect();
try {
  await client.query("BEGIN");
  const tenant = await client.query("INSERT INTO tenants(slug,name) VALUES($1,'Teste temporário IA') RETURNING id", [`ai-tier-${Date.now()}`]);
  const tenantId = tenant.rows[0].id;
  const base = [tenantId, "2026-10-01", "2026-10-30", "America/Sao_Paulo", "2026-10"];
  const first = await client.query(`INSERT INTO ai_analysis_reports(tenant_id,status,period_start,period_end,timezone,month_key,source,report_type) VALUES($1,'complete',$2,$3,$4,$5,'free','simple') RETURNING id`, base);
  assert(first.rows[0].id);
  await assert.rejects(client.query(`INSERT INTO ai_analysis_reports(tenant_id,status,period_start,period_end,timezone,month_key,source,report_type) VALUES($1,'complete',$2,$3,$4,$5,'free','simple')`, base), /duplicate key/);
  await client.query("ROLLBACK");
  await client.query("BEGIN");
  const tenantFull = await client.query("INSERT INTO tenants(slug,name) VALUES($1,'Teste temporário IA') RETURNING id", [`ai-tier-full-${Date.now()}`]);
  const fullBase = [tenantFull.rows[0].id, "2026-10-01", "2026-10-30", "America/Sao_Paulo", "2026-10"];
  // A análise completa é sempre paga: a migração 078 impede novas linhas de cortesia.
  await assert.rejects(client.query(`INSERT INTO ai_analysis_reports(tenant_id,status,period_start,period_end,timezone,month_key,source,report_type) VALUES($1,'complete',$2,$3,$4,$5,'free_full','full')`, fullBase), /ai_analysis_no_new_free_full/);
  await client.query("ROLLBACK");
  await client.query("BEGIN");
  const tenant2 = await client.query("INSERT INTO tenants(slug,name) VALUES($1,'Teste temporário IA') RETURNING id", [`ai-tier-paid-${Date.now()}`]);
  const purchase = await client.query("INSERT INTO ai_analysis_purchases(tenant_id,month_key,amount_cents,checkout_key,provider,status) VALUES($1,'2026-10',990,$2,'asaas','paid') RETURNING id", [tenant2.rows[0].id, `test-${Date.now()}-aaaaaaaaaaaaaaaa`]);
  await client.query(`INSERT INTO ai_analysis_reports(tenant_id,status,period_start,period_end,timezone,month_key,source,report_type,purchase_id) VALUES($1,'complete','2026-10-01','2026-10-30','America/Sao_Paulo','2026-10','paid','full',$2)`, [tenant2.rows[0].id, purchase.rows[0].id]);
  await assert.rejects(client.query(`INSERT INTO ai_analysis_reports(tenant_id,status,period_start,period_end,timezone,month_key,source,report_type,purchase_id) VALUES($1,'complete','2026-10-01','2026-10-30','America/Sao_Paulo','2026-10','paid','full',$2)`, [tenant2.rows[0].id, purchase.rows[0].id]), /duplicate key/);
  console.log("Monthly simple quota, no free full analysis, and one full report per purchase: PASS");
} finally {
  await client.query("ROLLBACK").catch(() => {});
  client.release();
  await db.end();
}
