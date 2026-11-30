import assert from "node:assert/strict";
import { Pool } from "pg";
import { ANALYSIS_PROMPT_VERSION, AnalysisSchema, buildSnapshot } from "../lib/ai-analysis.ts";
import { buildIntelligencePayload } from "../lib/business-intelligence.ts";

const url = new URL(process.env.DATABASE_URL || "postgres://localhost/invalid");
assert.equal(process.env.NODE_ENV, "development");
assert.equal(process.env.AI_ANALYSIS_LOCAL_PREVIEW, "true");
assert.equal(url.hostname, "postgres");
assert.equal(url.pathname, "/folhaagenda_local");
const db = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const tenant = await db.query("SELECT id FROM tenants WHERE slug=$1", ["lucasbarbearia"]);
  assert.equal(tenant.rows.length, 1);
  const snapshot = await buildSnapshot(db, tenant.rows[0].id);
  assert(snapshot.totals.bookings >= 104);
  assert.equal(snapshot.totals.bookings, snapshot.totals.confirmed + snapshot.totals.completed + snapshot.totals.no_show);
  assert.equal(snapshot.totals.bookings, snapshot.services.reduce((sum, service) => sum + service.bookings, 0));
  assert.equal(snapshot.totals.completedValueCents, snapshot.services.reduce((sum, service) => sum + service.completedValueCents, 0));
  assert.equal(snapshot.totals.completedMinutes, snapshot.services.reduce((sum, service) => sum + service.completedMinutes, 0));
  assert.equal(snapshot.totals.bookings, snapshot.movementHeatmap.reduce((sum, cell) => sum + cell.bookings, 0));
  const payload = buildIntelligencePayload(snapshot);
  assert(Buffer.byteLength(JSON.stringify(payload), "utf8") <= 24000, "payload local dentro do limite de envio Gemini");
  assert(!JSON.stringify(payload).includes("[Teste IA]"), "nomes dos recursos não são enviados à IA");
  const isolatedClient = await db.connect();
  try {
    await isolatedClient.query("BEGIN");
    const isolatedTenant = await isolatedClient.query("INSERT INTO tenants(slug,name) VALUES($1,$2) RETURNING id", [`ai-isolation-${Date.now()}`, "Teste temporário de isolamento"]);
    const isolated = await buildSnapshot(isolatedClient, isolatedTenant.rows[0].id);
    assert.equal(isolated.totals.bookings, 0, "estabelecimento temporário não acessa agendamentos da barbearia");
    assert.equal(isolated.totals.completedValueCents, 0);
  } finally {
    await isolatedClient.query("ROLLBACK");
    isolatedClient.release();
  }
  const reports = await db.query("SELECT analysis FROM ai_analysis_reports WHERE tenant_id=$1 AND model='simulated-fixture' AND prompt_version=$2", [tenant.rows[0].id, ANALYSIS_PROMPT_VERSION]);
  assert.equal(reports.rows.length, 1);
  AnalysisSchema.parse(reports.rows[0].analysis);
  console.log(JSON.stringify({ status: "PASS", bookings: snapshot.totals.bookings, completed: snapshot.totals.completed, completedMinutes: snapshot.totals.completedMinutes, payloadCharacters: JSON.stringify(payload).length, tenantIsolationChecked: true, reports: reports.rows.length }));
} finally {
  await db.end();
}
