import { z } from "zod";
import type { Snapshot } from "./ai-analysis";
import { buildIntelligencePayload, type Indicator, type IntelligencePayload } from "./business-intelligence";
import { FULL_PROMPT, RETRY_INSTRUCTION, SIMPLE_PROMPT } from "./ai-analysis-prompts";

const reference = z.string().min(1).max(90);
const referencedText = z.object({ texto: z.string().min(15).max(600), indicador_ids: z.array(reference).min(1).max(3) }).strict();
const simpleSchema = z.object({ resumo: z.string().min(30).max(600), destaques: z.array(referencedText).min(1).max(2), conselhos: z.array(referencedText).max(2) }).strict();
const fullSchema = z.object({
  resumo_executivo: z.string().min(30).max(900),
  diagnosticos: z.array(z.object({ categoria: z.enum(["desempenho_geral", "movimento_por_dia", "eficiencia_financeira", "servicos", "horarios", "faltas_e_cancelamentos", "clientes", "profissionais", "oportunidades"]), texto: z.string().min(15).max(700), indicador_ids: z.array(reference).min(1).max(4) }).strict()).max(9),
  pontos_positivos: z.array(referencedText).max(4),
  pontos_de_atencao: z.array(referencedText).max(4),
  graficos_recomendados: z.array(z.object({ dataset_id: reference, motivo: z.string().min(10).max(240) }).strict()).max(3),
  recomendacoes_prioritarias: z.array(z.object({
    titulo: z.string().min(10).max(140),
    categoria: z.enum(["agenda_e_horarios", "faltas_e_confirmacao", "servicos_e_oferta", "equipe", "retorno_de_clientes", "controle_e_dados"]),
    diagnostico: z.string().min(15).max(500),
    acao_pratica: z.string().min(15).max(600),
    passos: z.array(z.string().min(10).max(220)).min(2).max(4),
    justificativa: z.string().min(15).max(500),
    prioridade: z.number().int().min(1).max(3),
    esforco: z.enum(["baixo", "medio", "alto"]),
    prazo: z.enum(["esta_semana", "proximos_quinze_dias", "proximo_mes"]),
    impacto_potencial: z.string().max(300),
    confianca: z.enum(["baixa", "moderada", "alta"]),
    limitacoes: z.string().min(10).max(400),
    indicador_ids: z.array(reference).min(1).max(4),
    indicador_acompanhamento_id: reference,
    como_acompanhar: z.string().min(15).max(300),
    continuar_se: z.string().min(15).max(300),
    rever_se: z.string().min(15).max(300),
  }).strict()).max(3),
  limitacoes_dos_dados: z.array(z.string().min(5).max(250)).max(12),
}).strict();
export type SimpleAnalysis = z.infer<typeof simpleSchema> & { evidencias: Record<string, string> };
export type FullAnalysis = z.infer<typeof fullSchema> & { evidencias: Record<string, string> };
export type GeminiAnalysis = SimpleAnalysis | FullAnalysis;
export type AnalysisKind = "simple" | "full";
export const SIMPLE_MODEL = "gemini-3.1-flash-lite";
export const FULL_MODEL = "gemini-3.8-flash";
export const GEMINI_PROMPT_VERSION = "2026-11-09-gemini-v4";
export { SIMPLE_PROMPT, FULL_PROMPT };

function geminiSchema(input: unknown): unknown {
  if (Array.isArray(input)) return input.map(geminiSchema);
  if (!input || typeof input !== "object") return input;
  const supported = new Set(["type", "properties", "required", "additionalProperties", "items", "enum", "minItems", "maxItems", "minimum", "maximum", "description"]);
  return Object.fromEntries(Object.entries(input).filter(([key]) => supported.has(key)).map(([key, value]) =>
    [key, key === "properties" && value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).map(([property, schema]) => [property, geminiSchema(schema)]))
      : geminiSchema(value)]));
}

function evidence(indicator: Indicator): string {
  const value = indicator.unit === "cents" || indicator.unit === "cents_per_hour"
    ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(indicator.value / 100)
    : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(indicator.value) + (indicator.unit === "percent" ? "%" : "");
  const base = indicator.unit === "percent" && !indicator.id.endsWith("_change") ? ` (${indicator.numerator} de ${indicator.denominator} agendamentos)` : "";
  return `${indicator.label}: ${value}${base}`;
}

function validateReferences(payload: IntelligencePayload, analysis: z.infer<typeof simpleSchema> | z.infer<typeof fullSchema>): Record<string, string> {
  const known = new Map(payload.indicators.map((item) => [item.id, item]));
  const ids = "destaques" in analysis ? [...analysis.destaques, ...analysis.conselhos].flatMap((item) => item.indicador_ids) : [
    ...analysis.diagnosticos.flatMap((item) => item.indicador_ids), ...analysis.pontos_positivos.flatMap((item) => item.indicador_ids),
    ...analysis.pontos_de_atencao.flatMap((item) => item.indicador_ids), ...analysis.recomendacoes_prioritarias.flatMap((item) => [...item.indicador_ids, item.indicador_acompanhamento_id]),
  ];
  if (ids.some((id) => !known.has(id))) throw new Error("Gemini referenciou indicador inexistente.");
  if ("graficos_recomendados" in analysis && analysis.graficos_recomendados.some((item) => !payload.datasets.some((dataset) => dataset.id === item.dataset_id))) throw new Error("Gemini referenciou dataset inexistente.");
  const prose = JSON.stringify(analysis).replace(/"(?:indicador_ids|indicador_acompanhamento_id|dataset_id|prioridade)"\s*:\s*(?:\[[^\]]*\]|"[^"]*"|\d+)/g, "");
  if (/\d|R\$|%/.test(prose)) throw new Error("Gemini inseriu número não validado.");
  if ("recomendacoes_prioritarias" in analysis) {
    const priorities = analysis.recomendacoes_prioritarias.map((item) => item.prioridade);
    if (new Set(priorities).size !== priorities.length || priorities.some((value, index) => value !== index + 1)) throw new Error("Prioridades inválidas.");
    if (analysis.resumo_executivo.trim().split(/\s+/).length > 100) throw new Error("Resumo excede 100 palavras.");
  } else {
    if (analysis.resumo.trim().split(/\s+/).length > 60) throw new Error("Resumo excede 60 palavras.");
    if ([...analysis.destaques, ...analysis.conselhos].some((item) => item.texto.trim().split(/\s+/).length > 30)) throw new Error("Texto excede 30 palavras.");
  }
  return Object.fromEntries([...new Set(ids)].map((id) => [id, evidence(known.get(id)!)]));
}

/** Resumo curto e sem dados do cliente do motivo da falha, para orientar a segunda tentativa. */
function retryHint(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues.slice(0, 4).map((issue) => `${issue.path.join(".") || "raiz"}: ${issue.message}`).join("; ").slice(0, 400);
  if (error instanceof SyntaxError) return "a resposta não era JSON válido.";
  if (error instanceof Error && /^(Gemini|Prioridades|Resumo)/.test(error.message)) return error.message.slice(0, 200);
  return "";
}

export async function generateGeminiAnalysis(snapshot: Snapshot, kind: AnalysisKind): Promise<{ analysis: GeminiAnalysis; model: string; usage: { inputTokens: number; outputTokens: number } }> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("GEMINI_API_KEY ausente.");
  const payload = buildIntelligencePayload(snapshot);
  const serialized = JSON.stringify(payload);
  if (Buffer.byteLength(serialized, "utf8") > 24000) throw new Error("Indicadores excedem limite de entrada.");
  const model = kind === "simple" ? process.env.GEMINI_SIMPLE_MODEL || SIMPLE_MODEL : process.env.GEMINI_FULL_MODEL || FULL_MODEL;
  const schema = kind === "simple" ? simpleSchema : fullSchema;
  const prompt = kind === "simple" ? SIMPLE_PROMPT : FULL_PROMPT;
  const signal = AbortSignal.timeout(50_000);
  let inputTokens = 0;
  let outputTokens = 0;
  let failureHint = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const instruction = attempt === 0 ? prompt : `${prompt}\n${RETRY_INSTRUCTION}${failureHint ? ` Problema detectado: ${failureHint}` : ""}`;
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: instruction }] }, contents: [{ role: "user", parts: [{ text: serialized }] }], generationConfig: { responseMimeType: "application/json", responseJsonSchema: geminiSchema(z.toJSONSchema(schema)), maxOutputTokens: kind === "simple" ? 1800 : 7000, thinkingConfig: { thinkingLevel: "low" } } }),
      signal, cache: "no-store",
    });
    if (!response.ok) throw new Error(`Gemini indisponível (${response.status}).`);
    const json = await response.json() as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[]; usageMetadata?: { promptTokenCount?: number; totalTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } };
    const usedInput = json.usageMetadata?.promptTokenCount || 0;
    inputTokens += usedInput;
    outputTokens += Math.max(0, (json.usageMetadata?.totalTokenCount || 0) - usedInput, (json.usageMetadata?.candidatesTokenCount || 0) + (json.usageMetadata?.thoughtsTokenCount || 0));
    try {
      const candidate = json.candidates?.[0];
      if (!candidate || candidate.finishReason !== "STOP") throw new Error("Gemini não concluiu a análise.");
      const content = candidate.content?.parts?.map((part) => part.text || "").join("") || "";
      if (!content || Buffer.byteLength(content, "utf8") > 24000) throw new Error("Resposta do Gemini ausente ou excessiva.");
      const parsed = schema.parse(JSON.parse(content));
      const evidencias = validateReferences(payload, parsed);
      const analysis: GeminiAnalysis = kind === "simple" ? { ...simpleSchema.parse(parsed), evidencias } : { ...fullSchema.parse(parsed), evidencias };
      return { analysis, model, usage: { inputTokens, outputTokens } };
    } catch (error) {
      if (attempt === 1) throw error;
      failureHint = retryHint(error);
    }
  }
  throw new Error("Gemini não retornou uma análise válida.");
}
