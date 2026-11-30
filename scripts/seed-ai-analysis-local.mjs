// Idempotent, local-only fixture. Never use against production or a shared database.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { ANALYSIS_PROMPT_VERSION, AnalysisSchema, localPeriod, summarizeBookings } from "../lib/ai-analysis.ts";

if (process.env.NODE_ENV !== "development" || process.env.AI_ANALYSIS_LOCAL_PREVIEW !== "true") {
  throw new Error("Seed permitido apenas no preview local de desenvolvimento.");
}
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL ausente.");
const target = new URL(connectionString);
if (target.hostname !== "postgres" || target.pathname !== "/folhaagenda_local") {
  throw new Error("Seed permitido apenas no banco Docker folhaagenda_local.");
}
const db = new pg.Pool({ connectionString, connectionTimeoutMillis: 10000 });
const uuid = (value) => {
  const bytes = createHash("sha256").update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
const localDay = (offset) => {
  const now = localPeriod("America/Sao_Paulo").end;
  const date = new Date(`${now}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};
const tenant = await db.query("SELECT id, timezone, is_demo FROM tenants WHERE slug=$1", ["lucasbarbearia"]);
if (tenant.rows.length !== 1 || tenant.rows[0].timezone !== "America/Sao_Paulo" || tenant.rows[0].is_demo) {
  throw new Error("Tenant local lucasbarbearia não encontrada ou configuração inesperada.");
}
const tenantId = tenant.rows[0].id;
const professionals = ["[Teste IA] Caio", "[Teste IA] Bia", "[Teste IA] Rui"].map((name) => ({ id: uuid(`${tenantId}:professional:${name}`), name }));
const services = [
  { name: "[Teste IA] Corte", duration: 40, price: 4500 },
  { name: "[Teste IA] Barba", duration: 30, price: 3500 },
  { name: "[Teste IA] Corte e barba", duration: 60, price: 7000 },
  { name: "[Teste IA] Acabamento", duration: 20, price: 2500 },
].map((service) => ({ ...service, id: uuid(`${tenantId}:service:${service.name}`) }));
const customers = Array.from({ length: 18 }, (_, i) => ({
  id: uuid(`${tenantId}:customer:ai-fixture:${i}`),
  name: `[Teste IA] Cliente fictício ${String(i + 1).padStart(2, "0")}`,
  phone: `TESTE-IA-${String(i + 1).padStart(3, "0")}`,
}));
const client = await db.connect();
let inserted = 0;
try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`ai-fixture:${tenantId}`]);
  for (const item of professionals) await client.query(
    `INSERT INTO professionals(id,tenant_id,name,is_active) VALUES($1,$2,$3,false)
     ON CONFLICT(id) DO NOTHING`, [item.id, tenantId, item.name]);
  for (const item of services) await client.query(
    `INSERT INTO services(id,tenant_id,name,duration_minutes,price_cents,is_active)
     VALUES($1,$2,$3,$4,$5,false) ON CONFLICT(id) DO NOTHING`, [item.id, tenantId, item.name, item.duration, item.price]);
  for (const item of customers) await client.query(
    `INSERT INTO customers(id,tenant_id,name,phone,consent_messages) VALUES($1,$2,$3,$4,false)
     ON CONFLICT(id) DO NOTHING`, [item.id, tenantId, item.name, item.phone]);
  for (let offset = -59; offset <= -1; offset++) {
    const slots = offset >= -29 ? [9, 11, 14, 16] : [10, 15];
    for (let i = 0; i < slots.length; i++) {
      const service = services[(i + Math.abs(offset)) % services.length];
      const professional = professionals[(i + Math.abs(offset)) % professionals.length];
      const customer = customers[(i * 7 + Math.abs(offset)) % customers.length];
      const status = (i + Math.abs(offset)) % 11 === 0 ? "no_show" : (i + Math.abs(offset)) % 9 === 0 ? "cancelled" : "completed";
      const start = new Date(`${localDay(offset)}T${String(slots[i]).padStart(2, "0")}:00:00-03:00`);
      const end = new Date(start.getTime() + service.duration * 60000);
      const key = `ai-fixture:v1:${offset}:${i}`;
      const result = await client.query(
        `INSERT INTO appointments(tenant_id,professional_id,service_id,customer_id,start_at,end_at,
          service_name,duration_minutes,price_cents,service_version,status,cancel_token,idempotency_key,
          reminder_sent,reminder_24h_sent,whatsapp_confirmation_sent,post_service_sent)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,1,$10,$11,$12,true,true,true,true)
         ON CONFLICT(tenant_id,idempotency_key) DO NOTHING`,
        [tenantId, professional.id, service.id, customer.id, start, end, service.name, service.duration,
          service.price, status, randomBytes(32).toString("hex"), key]);
      inserted += result.rowCount || 0;
    }
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally { client.release(); }

const period = localPeriod("America/Sao_Paulo");
const previousEnd = localDay(-30);
const previousStart = localDay(-59);
const data = await db.query(
  `SELECT a.status,a.price_cents,a.service_id,a.professional_id,a.service_name,
          p.name AS professional_name,(a.start_at AT TIME ZONE $2)::date::text AS local_date,
          EXTRACT(HOUR FROM a.start_at AT TIME ZONE $2)::int AS local_hour,
          EXTRACT(DOW FROM a.start_at AT TIME ZONE $2)::int AS local_weekday
     FROM appointments a JOIN professionals p ON p.id=a.professional_id AND p.tenant_id=a.tenant_id
    WHERE a.tenant_id=$1 AND a.idempotency_key LIKE 'ai-fixture:v1:%'`, [tenantId, period.timezone]);
const current = data.rows.filter((row) => row.local_date >= period.start && row.local_date <= period.end);
const previous = data.rows.filter((row) => row.local_date >= previousStart && row.local_date <= previousEnd);
const snapshot = summarizeBookings(current, period);
snapshot.previousPeriod = { start: previousStart, end: previousEnd, totals: summarizeBookings(previous, period).totals };
assert(snapshot.totals.bookings > 0 && snapshot.previousPeriod.totals.bookings > 0);
const lead = snapshot.services[0];
const busiest = [...snapshot.weekdays].sort((a, b) => b.bookings - a.bookings)[0];
const money = (cents) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const percent = (count, total) => `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(count / total * 100)}%`;
const scheduled = snapshot.totals.bookings + snapshot.totals.cancelled;
const analysis = {
  summary: `Prévia simulada: ${snapshot.totals.no_show} faltas em ${snapshot.totals.bookings} agendamentos não cancelados e ${snapshot.totals.cancelled} cancelamentos em ${scheduled} marcações nos últimos 30 dias. Priorize um teste pequeno de confirmação consentida e registre os motivos de cancelamento. Antes de alterar escala ou preços, meça disponibilidade, pagamentos e custos.`,
  sections: [
    { title: "Faltas", findings: [{ observation: `${snapshot.totals.no_show} faltas em ${snapshot.totals.bookings} agendamentos não cancelados (${percent(snapshot.totals.no_show, snapshot.totals.bookings)}) de ${period.start} a ${period.end}.`, interpretation: "O volume justifica revisar o processo de confirmação; o snapshot não mostra a causa das faltas.", evidence: ["totals"] }] },
    { title: "Cancelamentos", findings: [{ observation: `${snapshot.totals.cancelled} cancelamentos em ${scheduled} marcações (${percent(snapshot.totals.cancelled, scheduled)}) de ${period.start} a ${period.end}.`, interpretation: "É preciso registrar motivo e antecedência antes de mudar a política de reagendamento.", evidence: ["totals"] }] },
    { title: "Serviços", findings: [{ observation: `${lead.name} teve ${lead.bookings} agendamentos não cancelados de ${period.start} a ${period.end}.`, interpretation: "Volume registrado não comprova margem, ocupação ou necessidade de reajuste.", evidence: ["services.0"] }] },
    { title: "Dias e equipe", findings: [{ observation: `${busiest.day} somou ${busiest.bookings} agendamentos não cancelados de ${period.start} a ${period.end}.`, interpretation: "A oferta de horários e as jornadas não estão no snapshot; não há base para mudar a escala.", evidence: [`weekdays.${snapshot.weekdays.indexOf(busiest)}`] }] },
    { title: "Valor e comparação", findings: [{ observation: `${snapshot.totals.completed} atendimentos concluídos somaram ${money(snapshot.totals.completedValueCents)} de valor cadastrado estimado de ${period.start} a ${period.end}.`, interpretation: "Esse valor não comprova pagamentos recebidos ou lucro.", evidence: ["totals"] }, { observation: `${snapshot.totals.bookings} agendamentos não cancelados no período atual e ${snapshot.previousPeriod.totals.bookings} no período anterior de ${snapshot.previousPeriod.start} a ${snapshot.previousPeriod.end}.`, interpretation: "A simulação oferece mais horários por dia no período atual; a diferença não demonstra crescimento de demanda.", evidence: ["totals", "previousPeriod"] }] },
  ],
  actions: [
    { id: "a1", title: "Testar confirmação manual consentida", why: `${snapshot.totals.no_show} faltas em ${snapshot.totals.bookings} agendamentos justificam um teste pequeno.`, how: "Conferir consentimento e testar confirmação manual em uma parte pequena dos próximos agendamentos, registrando quem recebeu contato.", measurement: { indicator: "Taxa de faltas", numerator: "faltas no grupo acompanhado", denominator: "agendamentos não cancelados no grupo acompanhado", observationPeriod: "próximas quatro semanas", reviewAfter: "revisar em 30 dias" }, evidence: ["totals"] },
    { id: "a2", title: "Registrar motivo e antecedência dos cancelamentos", why: `${snapshot.totals.cancelled} cancelamentos ocorreram sem motivo disponível no snapshot.`, how: "Criar um registro simples para motivo declarado e antecedência em cada novo cancelamento; revisar se o preenchimento é consistente.", measurement: { indicator: "Cobertura do motivo de cancelamento", numerator: "cancelamentos com motivo e antecedência registrados", denominator: "todos os cancelamentos do período", observationPeriod: "próximas quatro semanas", reviewAfter: "revisar em 30 dias" }, evidence: ["totals"] },
    { id: "a3", title: "Medir horários ofertados antes de alterar a escala", why: `${busiest.bookings} agendamentos em ${busiest.day} não medem ocupação sem horários ofertados.`, how: "Comparar por dia e profissional os horários realmente ofertados, os agendamentos e os atendimentos concluídos, sem avaliar qualidade individual.", measurement: { indicator: "Agendamentos por horário ofertado", numerator: "agendamentos não cancelados por dia", denominator: "horários efetivamente ofertados no mesmo dia", observationPeriod: "próximas quatro semanas", reviewAfter: "revisar em 30 dias" }, evidence: [`weekdays.${snapshot.weekdays.indexOf(busiest)}`] },
  ],
  priorities: [
    { actionId: "a1", reason: "Faltas observadas e teste pequeno, reversível e de baixo custo." },
    { actionId: "a2", reason: "Preenche uma lacuna de dados antes de qualquer mudança de política." },
    { actionId: "a3", reason: "Evita ampliar jornada com base apenas no volume registrado." },
  ],
  caveats: "Relatório simulado com dados fictícios e regras determinísticas; nenhuma chamada à OpenAI. O período atual inclui o dia de hoje ainda incompleto e a oferta de horários fictícia mudou entre períodos. Faltam disponibilidade, motivos, confirmação enviada, pagamentos e custos. Não é possível concluir demanda reprimida, lucratividade, causa das faltas ou desempenho individual.",
};
AnalysisSchema.parse(analysis);
const reportId = uuid(`${tenantId}:ai-fixture-report:v4:${period.end}`);
await db.query(
  `INSERT INTO ai_analysis_reports(id,tenant_id,status,period_start,period_end,timezone,model,prompt_version,snapshot,analysis,completed_at)
   VALUES($1,$2,'complete',$3,$4,$5,'simulated-fixture',$6,$7::jsonb,$8::jsonb,NOW())
   ON CONFLICT(id) DO UPDATE SET snapshot=EXCLUDED.snapshot,analysis=EXCLUDED.analysis,completed_at=NOW()
   WHERE ai_analysis_reports.tenant_id=EXCLUDED.tenant_id AND ai_analysis_reports.model='simulated-fixture'`,
  [reportId, tenantId, period.start, period.end, period.timezone, ANALYSIS_PROMPT_VERSION, JSON.stringify(snapshot), JSON.stringify(analysis)]);
console.log(JSON.stringify({ tenant: "lucasbarbearia", insertedAppointments: inserted, fixtureAppointments: data.rows.length,
  currentNonCancelled: snapshot.totals.bookings, previousNonCancelled: snapshot.previousPeriod.totals.bookings,
  simulatedReportId: reportId }));
await db.end();
