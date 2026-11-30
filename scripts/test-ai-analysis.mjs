import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ANALYSIS_PROMPT_VERSION, AnalysisSchema, buildSnapshot, localPeriod, monthKey, summarizeBookings } from "../lib/ai-analysis.ts";
import { buildAnalysisChartData } from "../lib/analysis-chart-data.ts";
import { buildIntelligencePayload } from "../lib/business-intelligence.ts";
import { EXTRA_ANALYSIS_PRICE_CENTS, processAnalysisPaymentEvent, safeAsaasInvoiceUrl } from "../lib/ai-analysis-billing.ts";
import { localAnalysisPreviewAllowed } from "../lib/ai-analysis-local-preview.ts";

assert.deepEqual(localPeriod("America/Sao_Paulo", new Date("2026-10-29T02:30:00Z")), {
  start: "2026-09-29", end: "2026-10-28", timezone: "America/Sao_Paulo",
});

const period = { start: "2026-09-30", end: "2026-10-29", timezone: "America/Sao_Paulo" };
assert.equal(ANALYSIS_PROMPT_VERSION, "2026-10-30-v4");
for (const path of ["app/api/painel/analises/route.ts", "app/api/painel/analises/purchase/route.ts"]) {
  const route = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(route, /status: 503/, `${path} permanece bloqueada`);
}
const originalNodeEnv = process.env.NODE_ENV;
const originalPreview = process.env.AI_ANALYSIS_LOCAL_PREVIEW;
try {
  process.env.NODE_ENV = "development";
  process.env.AI_ANALYSIS_LOCAL_PREVIEW = "true";
  assert.equal(localAnalysisPreviewAllowed("lucasbarbearia"), true);
  assert.equal(localAnalysisPreviewAllowed("outro-estabelecimento"), false);
  process.env.NODE_ENV = "production";
  assert.equal(localAnalysisPreviewAllowed("lucasbarbearia"), false);
} finally {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
  if (originalPreview === undefined) delete process.env.AI_ANALYSIS_LOCAL_PREVIEW;
  else process.env.AI_ANALYSIS_LOCAL_PREVIEW = originalPreview;
}
const migration = readFileSync(new URL("../db/migrations/001_initial_schema.sql", import.meta.url), "utf8");
const handlers = readFileSync(new URL("../app/api/painel/analises/analysis-handlers.ts", import.meta.url), "utf8");
assert.match(handlers, /model='simulated-fixture'/, "prévia local não lista relatórios anteriores");
assert.equal(handlers.includes("FULL_FREE"), false, "análise completa não pode ser gratuita");
assert.equal(handlers.includes("'free_full'"), false, "handler não cria relatórios de cortesia");
assert.match(handlers, /kind === "full"\) \{[\s\S]*status='paid'/, "análise completa exige crédito pago");
const purchaseRoute = readFileSync(new URL("../app/api/painel/analises/purchase/route.ts", import.meta.url), "utf8");
assert.equal(purchaseRoute.includes("FULL_FREE"), false);
const paidOnly = readFileSync(new URL("../db/migrations/001_initial_schema.sql", import.meta.url), "utf8");
assert.match(paidOnly, /ai_analysis_no_new_free_full/);
assert.match(migration, /ai_analysis_one_free_per_month/);
assert.match(migration, /ai_analysis_one_report_per_purchase/);
assert.equal(monthKey("America/Sao_Paulo", new Date("2026-11-01T02:30:00Z")), "2026-10");
assert.equal(EXTRA_ANALYSIS_PRICE_CENTS, 990);
assert.equal(safeAsaasInvoiceUrl("javascript:alert(1)"), null);
assert.equal(safeAsaasInvoiceUrl("https://pagamento.exemplo.com/redirect"), null);
const bookings = [
  { status: "completed", price_cents: 5000, duration_minutes: 30, service_id: "s1", service_name: "Corte", professional_id: "p1", professional_name: "Ana", local_hour: 10, local_weekday: 4 },
  { status: "no_show", price_cents: 5000, service_id: "s1", service_name: "Corte", professional_id: "p2", professional_name: "Ana", local_hour: 10, local_weekday: 4 },
  { status: "cancelled", price_cents: 5000, service_id: "s1", service_name: "Corte", professional_id: "p1", professional_name: "Ana", local_hour: 11, local_weekday: 4 },
  { status: "confirmed", price_cents: 7000, service_id: "s2", service_name: "Barba", professional_id: "p1", professional_name: "Ana", local_hour: 15, local_weekday: 5 },
];
const snapshot = summarizeBookings(bookings, period);
const intelligence = buildIntelligencePayload(snapshot);
assert.equal(intelligence.indicators.find((indicator) => indicator.id === "estimated_value_per_completed_hour").value, 10000);
assert.equal(intelligence.indicators.find((indicator) => indicator.id === "no_show_rate").value, 33.33);
assert.equal(JSON.stringify(intelligence).includes("Ana"), false);
assert.equal(JSON.stringify(intelligence).includes("Corte"), false);
assert.equal(snapshot.totals.bookings, 3);
assert.equal(snapshot.totals.cancelled, 1);
assert.equal(snapshot.totals.completedValueCents, 5000);
assert.equal(snapshot.services.find((s) => s.name === "Corte").cancelled, 1);
assert.equal(snapshot.weekdays[4].no_show, 1);
assert.equal(snapshot.weekdays[4].bookings, 2);
assert.equal(snapshot.hours[11].bookings, 0);
assert.equal(snapshot.movementHeatmap[4 * 24 + 10].bookings, 2);
assert.equal(snapshot.movementHeatmap[4 * 24 + 11].bookings, 0, "cancelamento não ocupa célula de movimento");
assert.equal(snapshot.professionals.length, 2, "profissionais homônimos não podem ser agrupados");
assert.equal(snapshot.professionals.find((p) => p.bookings === 2).topServices.length, 2);

const queries = [];
const fakePool = { query: async (sql, params) => {
  queries.push({ sql, params });
  return queries.length === 1 ? { rows: [{ timezone: "America/Sao_Paulo" }] } : { rows: [
    { kind: "totals", id: "", secondary: "", name: "", bucket: -1, status: "completed", quantity: 1, completed_value_cents: 5000 },
    { kind: "totals", id: "", secondary: "", name: "", bucket: -1, status: "no_show", quantity: 1, completed_value_cents: 0 },
    { kind: "totals", id: "", secondary: "", name: "", bucket: -1, status: "confirmed", quantity: 1, completed_value_cents: 0 },
    { kind: "totals", id: "", secondary: "", name: "", bucket: -1, status: "cancelled", quantity: 1, completed_value_cents: 0 },
    { kind: "previous", id: "", secondary: "", name: "", bucket: -1, status: "completed", quantity: 1, completed_value_cents: 5000 },
  ] };
} };
const built = await buildSnapshot(fakePool, "tenant-a");
assert.equal(built.totals.bookings, 3);
assert.equal(built.previousPeriod.totals.completed, 1);
assert.equal(queries[0].params[0], "tenant-a");
assert.equal(queries[1].params[0], "tenant-a");
assert.match(queries[1].sql, /a\.tenant_id=\$1/);
assert.match(queries[1].sql, /p\.tenant_id=a\.tenant_id/);
assert.match(queries[1].sql, /GROUP BY/);
assert.match(queries[1].sql, /weekday_hour/);
assert.equal(JSON.stringify(built).includes("customer"), false);
const isolatedPool = { query: async (sql, params) => sql.includes("FROM tenants") ? { rows: [{ timezone: "America/Sao_Paulo" }] } : { rows: [{ kind: "totals", status: "completed", quantity: params[0] === "tenant-a" ? 2 : 7, completed_value_cents: 1000, scheduled_minutes: 60, completed_minutes: 60 }] } };
assert.equal((await buildSnapshot(isolatedPool, "tenant-a")).totals.completed, 2);
assert.equal((await buildSnapshot(isolatedPool, "tenant-b")).totals.completed, 7);

const billingQueries = [];
const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const billingClient = { query: async (sql, params = []) => {
  billingQueries.push({ sql, params });
  if (sql.includes("FROM ai_analysis_purchases p")) return { rows: [{ id: orderId, tenant_id: "tenant-a", status: "pending", amount_cents: 990, asaas_customer_id: "cus_a" }] };
  return { rows: [] };
}, release() {} };
const billingPool = { connect: async () => billingClient };
const event = { event: "PAYMENT_CONFIRMED", payment: { id: "pay_test", externalReference: `analysis:${orderId}`, value: 9.90, customer: "cus_other", status: "CONFIRMED" } };
assert.equal(await processAnalysisPaymentEvent(billingPool, event), true);
assert.equal(billingQueries.some(({ sql }) => sql.includes("status='paid'")), false, "cliente de outro estabelecimento não recebe crédito");
billingQueries.length = 0;
event.payment.customer = "cus_a";
event.payment.value = 8.90;
await processAnalysisPaymentEvent(billingPool, event);
assert.equal(billingQueries.some(({ sql }) => sql.includes("status='paid'")), false, "valor incorreto não recebe crédito");
billingQueries.length = 0;
event.payment.value = 9.90;
await processAnalysisPaymentEvent(billingPool, event);
assert.equal(billingQueries.some(({ sql }) => sql.includes("status='paid'")), true);

assert.equal(AnalysisSchema.safeParse({ summary: "x", sections: [], actions: [], priorities: [], caveats: "x" }).success, false);

const chartData = buildAnalysisChartData(snapshot);
assert.equal(chartData.status.find((item) => item.label === "Concluídos").value, 1);
assert.equal(chartData.status.find((item) => item.label === "Cancelados").value, 1);
assert.equal(chartData.hours.map((item) => item.label).join(","), "10h,15h");
assert.equal(chartData.services[0].label, "Corte");
assert.equal(chartData.heatmapMax, 2);
assert.equal(chartData.comparison.length, 0, "sem período anterior não há comparação");
const withPrevious = buildAnalysisChartData({ ...snapshot, previousPeriod: { start: "2026-08-31", end: "2026-09-29", totals: { ...snapshot.totals, bookings: 2 } } });
assert.equal(withPrevious.comparison[0].changeText, "+50%");
assert.equal(JSON.stringify(chartData).includes("customer"), false);
const extended = buildIntelligencePayload(snapshot);
assert.equal(extended.indicators.find((item) => item.id === "completion_rate").value, 33.33);
assert(extended.opportunities.every((item) => item.indicatorIds.every((id) => extended.indicators.some((indicator) => indicator.id === id))), "oportunidades referenciam indicadores existentes");
console.log("AI analysis aggregation, isolation and provider contract: PASS");
