import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { summarizeBookings } from "../lib/ai-analysis.ts";
import { buildIntelligencePayload } from "../lib/business-intelligence.ts";
import { FULL_MODEL, FULL_PROMPT, SIMPLE_MODEL, SIMPLE_PROMPT, generateGeminiAnalysis } from "../lib/ai-analysis-gemini.ts";

const period = { start: "2026-10-01", end: "2026-10-30", timezone: "America/Sao_Paulo" };
const snapshot = summarizeBookings([
  { status: "completed", price_cents: 5000, duration_minutes: 30, service_id: "secret-service-id", service_name: "Nome confidencial", professional_id: "secret-professional-id", professional_name: "Pessoa confidencial", local_hour: 10, local_weekday: 4 },
  { status: "no_show", price_cents: 5000, duration_minutes: 30, service_id: "secret-service-id", service_name: "Nome confidencial", professional_id: "secret-professional-id", professional_name: "Pessoa confidencial", local_hour: 11, local_weekday: 4 },
], period);
const payload = buildIntelligencePayload(snapshot);
assert.equal(payload.indicators.find((item) => item.id === "estimated_value_per_completed_hour")?.value, 10000);
assert.equal(JSON.stringify(payload).includes("confidencial"), false);
const migration = readFileSync(new URL("../db/migrations/075_ai_analysis_tiers.sql", import.meta.url), "utf8");
assert.match(migration, /report_type/);
const handler = readFileSync(new URL("../app/api/painel/analises/analysis-handlers.ts", import.meta.url), "utf8");
assert.match(handler, /kind === "simple"/);
assert.match(handler, /kind === "full"/);
for (const topic of ["DESEMPENHO GERAL", "MOVIMENTO POR DIA", "EFICIÊNCIA FINANCEIRA", "SERVIÇOS", "HORÁRIOS", "FALTAS E CANCELAMENTOS", "CLIENTES", "PROFISSIONAIS", "OPORTUNIDADES", "PLANO DE AÇÃO"]) assert(FULL_PROMPT.includes(topic));

for (const [name, text] of [["SIMPLE_PROMPT", SIMPLE_PROMPT], ["FULL_PROMPT", FULL_PROMPT]]) assert.equal(/\d/.test(text), false, `${name} não pode conter algarismos (induz o modelo a imitá-los)`);
for (const rule of ["indicador_acompanhamento_id", "unavailable", "hipótese", "alavanca", "somente com JSON válido"]) assert(FULL_PROMPT.includes(rule), `FULL_PROMPT sem: ${rule}`);
assert(SIMPLE_PROMPT.includes("sessenta palavras") && SIMPLE_PROMPT.includes("trinta palavras"));
assert(FULL_PROMPT.length > SIMPLE_PROMPT.length * 2, "a análise completa deve ser bem mais profunda que a simples");

const simple = { conselhos: [], resumo: "Os atendimentos concluídos e as faltas permitem revisar a rotina de confirmação com cautela.", destaques: [{ texto: "Revise a confirmação dos agendamentos sem atribuir uma causa às faltas.", indicador_ids: ["no_show_rate"] }] };
const full = { resumo_executivo: "A agenda mostra oportunidades de acompanhar faltas e a composição dos serviços antes de alterar processos.", diagnosticos: [{ categoria: "faltas_e_cancelamentos", texto: "As faltas registradas justificam uma revisão cuidadosa do processo de confirmação.", indicador_ids: ["no_show_rate"] }], pontos_positivos: [{ texto: "Atendimentos concluídos oferecem uma base para acompanhar a rotina.", indicador_ids: ["completed"] }], pontos_de_atencao: [{ texto: "As faltas merecem acompanhamento sem atribuição de causa.", indicador_ids: ["no_show_rate"] }], graficos_recomendados: [{ dataset_id: "absences", motivo: "Ajuda a acompanhar faltas e cancelamentos." }], recomendacoes_prioritarias: [{ titulo: "Revisar confirmações consentidas", categoria: "faltas_e_confirmacao", passos: ["Liste os horários com mais faltas registradas.", "Combine com a equipe uma confirmação antecipada."], esforco: "baixo", prazo: "esta_semana", diagnostico: "As faltas observadas justificam uma revisão do processo.", acao_pratica: "Confira o consentimento e revise a confirmação manual com a equipe.", justificativa: "É uma mudança pequena, reversível e baseada na agenda.", prioridade: 1, impacto_potencial: "", confianca: "moderada", limitacoes: "Motivos das faltas não foram registrados.", indicador_ids: ["no_show_rate"], indicador_acompanhamento_id: "no_show_rate", como_acompanhar: "Compare a taxa de faltas com a quantidade de agendamentos no próximo período.", continuar_se: "As faltas diminuírem sem reduzir as marcações.", rever_se: "As faltas não diminuírem ou os clientes relatarem dificuldade." }], limitacoes_dos_dados: ["Pagamentos e custos não estão disponíveis."] };
const originalFetch = globalThis.fetch;
const originalKey = process.env.GEMINI_API_KEY;
process.env.GEMINI_API_KEY = "test-only";
let answer = simple;
let queuedAnswers = [];
let callCount = 0;
globalThis.fetch = async (url, options) => {
  callCount++;
  const body = JSON.parse(options.body);
  assert.match(url, /generativelanguage\.googleapis\.com/);
  assert.equal(options.headers["x-goog-api-key"], "test-only");
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.equal(body.generationConfig.responseJsonSchema.type, "object");
  assert(body.generationConfig.responseJsonSchema.properties[body.generationConfig.maxOutputTokens === 1800 ? "resumo" : "resumo_executivo"]);
  assert.equal(body.generationConfig.responseJsonSchema.$schema, undefined);
  assert(body.generationConfig.maxOutputTokens <= 7000);
  assert.equal(body.generationConfig.thinkingConfig.thinkingLevel, "low");
  const sent = body.contents[0].parts[0].text;
  assert(sent.length <= 24000);
  assert.equal(sent.includes("Nome confidencial"), false);
  assert.equal(sent.includes("Pessoa confidencial"), false);
  assert.equal(sent.includes("secret-service-id"), false);
  assert.equal(sent.includes("test-only"), false);
  const responseAnswer = queuedAnswers.shift() || answer;
  return { ok: true, json: async () => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(responseAnswer) }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 80, totalTokenCount: 180 } }) };
};
try {
  const resultSimple = await generateGeminiAnalysis(snapshot, "simple");
  assert.equal(resultSimple.model, SIMPLE_MODEL);
  assert(resultSimple.analysis.evidencias.no_show_rate.includes("50%"));
  answer = full;
  const resultFull = await generateGeminiAnalysis(snapshot, "full");
  assert.equal(resultFull.model, FULL_MODEL);
  assert.equal(resultFull.analysis.recomendacoes_prioritarias.length, 1);
  answer = { ...full, graficos_recomendados: [{ dataset_id: "unknown", motivo: "Um gráfico sem dataset disponível." }] };
  await assert.rejects(generateGeminiAnalysis(snapshot, "full"), /dataset inexistente/);
  answer = { ...simple, destaques: [{ texto: "Há uma taxa de 99% que não veio dos indicadores.", indicador_ids: ["no_show_rate"] }] };
  await assert.rejects(generateGeminiAnalysis(snapshot, "simple"), /número não validado/);
  assert.equal(callCount, 6);
  queuedAnswers = [answer, simple];
  const sentInstructions = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => { sentInstructions.push(JSON.parse(options.body).systemInstruction.parts[0].text); return previousFetch(url, options); };
  const recovered = await generateGeminiAnalysis(snapshot, "simple");
  assert.equal(recovered.usage.inputTokens, 200);
  assert.equal(callCount, 8);
  assert.equal(sentInstructions.length, 2);
  assert(!sentInstructions[0].includes("Problema detectado"));
  assert.match(sentInstructions[1], /Problema detectado: Gemini inseriu número não validado/);
  globalThis.fetch = previousFetch;
  globalThis.fetch = async () => { throw new Error("Gemini indisponível"); };
  await assert.rejects(generateGeminiAnalysis(snapshot, "simple"), /Gemini indisponível/);
  assert(buildIntelligencePayload(snapshot).indicators.length > 0, "estatísticas funcionam sem Gemini");
} finally {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalKey;
}
console.log("Gemini simple/full, payload, evidence, failure: PASS");
