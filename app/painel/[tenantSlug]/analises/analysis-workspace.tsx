"use client";

import { useCallback, useEffect, useState } from "react";
import { usePanelFetch } from "@/lib/panel-client";
import { readAnalysisResponse } from "@/lib/analysis-response-client";
import type { Analysis, Snapshot } from "@/lib/ai-analysis";
import type { IntelligencePayload } from "@/lib/business-intelligence";
import type { FullAnalysis, SimpleAnalysis, AnalysisKind } from "@/lib/ai-analysis-gemini";
import { buildAnalysisChartData, type ChartDatasetId } from "@/lib/analysis-chart-data";
import { BarChart, ChartCard, ColumnChart, ComparisonChart, Heatmap } from "@/components/features/panel/analysis/AnalysisCharts";
import { FileDown, Lock, Sparkles } from "lucide-react";

type ReportSummary = { id: string; report_type?: AnalysisKind | null; period_start: string; period_end: string; created_at: string };
type LegacyAnalysis = { summary: string; sections: { title: string; finding: string; action: string; measurement: string }[]; priorities: { action: string; reason: string; measurement: string }[]; caveats: string };
type Report = ReportSummary & { snapshot: Snapshot; intelligence?: IntelligencePayload; analysis: Analysis | LegacyAnalysis | FullAnalysis | SimpleAnalysis; timezone: string; model?: string };
type Quota = { month: string; freeAvailable: boolean; paidCredits: number; extraPriceCents: number; purchasesEnabled: boolean };
type PixPurchase = { id: string; status: string; qrCode?: string | null; qrCodeBase64?: string | null; reportId?: string | null; reportStatus?: string | null; generationAttempts?: number };
const number = new Intl.NumberFormat("pt-BR");
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const date = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC" });
const indicatorText = (report: Report, id: string) => { const item = report.intelligence?.indicators.find((indicator) => indicator.id === id); return item ? item.unit === "percent" ? `${number.format(item.value)}% (${number.format(item.numerator)} de ${number.format(item.denominator)} marcações)` : item.unit === "cents" || item.unit === "cents_per_hour" ? money(item.value) : number.format(item.value) : "Indisponível"; };
const isCurrentAnalysis = (analysis: Report["analysis"]): analysis is Analysis => "actions" in analysis;
const isFullAnalysis = (analysis: Report["analysis"]): analysis is FullAnalysis => "resumo_executivo" in analysis;
const isSimpleAnalysis = (analysis: Report["analysis"]): analysis is SimpleAnalysis => "resumo" in analysis;

const categoryLabels: Record<string, string> = { agenda_e_horarios: "Agenda e horários", faltas_e_confirmacao: "Faltas e confirmação", servicos_e_oferta: "Serviços e oferta", equipe: "Equipe", retorno_de_clientes: "Retorno de clientes", controle_e_dados: "Controle e dados" };
const effortLabels: Record<string, string> = { baixo: "Esforço baixo", medio: "Esforço médio", alto: "Esforço alto" };
const deadlineLabels: Record<string, string> = { esta_semana: "Fazer esta semana", proximos_quinze_dias: "Fazer em até quinze dias", proximo_mes: "Planejar para o próximo mês" };

function ReportCharts({ report, analysis }: { report: Report; analysis: FullAnalysis }) {
  const data = buildAnalysisChartData(report.snapshot);
  const reasons = new Map<string, string>(analysis.graficos_recomendados.map((item) => [item.dataset_id, item.motivo]));
  const cards: { id: ChartDatasetId | "hours" | "professionals"; node: React.ReactNode }[] = [
    { id: "period_comparison", node: <ChartCard title="Este período contra o anterior" description="Barra verde: últimos trinta dias. Barra cinza: os trinta dias anteriores." aiNote={reasons.get("period_comparison")}><ComparisonChart items={data.comparison} /></ChartCard> },
    { id: "absences", node: <ChartCard title="Como terminaram os agendamentos" description="Veja quantos agendamentos foram concluídos, confirmados, cancelados ou tiveram falta." aiNote={reasons.get("absences")}><BarChart label="Situação dos agendamentos" items={data.status} /></ChartCard> },
    { id: "weekday_movement", node: <ChartCard title="Atendimentos concluídos por dia da semana" description="Média por ocorrência do dia no período. O dia atual pode estar incompleto." aiNote={reasons.get("weekday_movement")}><ColumnChart label="Média de concluídos por dia da semana" items={data.weekdayMovement} /></ChartCard> },
    { id: "weekday_estimated_value", node: <ChartCard title="Valor concluído estimado por dia da semana" description="Soma dos preços cadastrados dos atendimentos concluídos; não é receita recebida." aiNote={reasons.get("weekday_estimated_value")}><ColumnChart label="Valor estimado por dia da semana" items={data.weekdayValue} /></ChartCard> },
    { id: "service_estimated_value_per_hour", node: <ChartCard title="Valor cadastrado por hora agendada" description="Serviços com atendimentos concluídos. Valor cadastrado não comprova pagamento ou lucro." aiNote={reasons.get("service_estimated_value_per_hour")}><BarChart label="Valor estimado por serviço" items={data.services} /></ChartCard> },
    { id: "hours", node: <ChartCard title="Horários mais procurados" description="Agendamentos iniciados em cada hora do dia."><ColumnChart label="Agendamentos por hora" items={data.hours} /></ChartCard> },
    { id: "professionals", node: <ChartCard title="Agendamentos por profissional" description="Diferenças podem refletir jornadas e serviços distintos; não medem qualidade."><BarChart label="Agendamentos por profissional" items={data.professionals} /></ChartCard> },
  ];
  const chosen = analysis.graficos_recomendados.map((item) => item.dataset_id).filter((id) => cards.some((card) => card.id === id));
  const featured = [...new Set(chosen)].slice(0, 3);
  if (featured.length === 0) featured.push(...(data.comparison.length ? ["period_comparison"] : ["weekday_movement"]), "absences");
  return <section><h3 className="text-base font-bold text-ink">Entenda pelos gráficos</h3><p className="mt-1 text-sm text-muted">Cada gráfico mostra dados salvos com este relatório.</p><div className="mt-3 grid gap-3 md:grid-cols-2">{featured.map((id) => <div key={id} className="min-w-0">{cards.find((card) => card.id === id)?.node}</div>)}</div><details className="mt-4 print-details"><summary className="cursor-pointer font-semibold text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Ver mais gráficos</summary><div className="mt-3 grid gap-3 md:grid-cols-2">{cards.filter((card) => !featured.includes(card.id)).map((card) => <div key={card.id} className="min-w-0">{card.node}</div>)}</div><div className="mt-3"><ChartCard title="Mapa de movimento" description="Agendamentos iniciados por dia da semana e hora. Não mede horários livres."><Heatmap rows={data.heatmap} max={data.heatmapMax} /></ChartCard></div></details></section>;
}

function DecisionReport({ analysis }: { analysis: Report["analysis"] }) {
  if (isSimpleAnalysis(analysis)) return <><section><h3 className="text-base font-bold text-ink">O que chama atenção</h3><div className="mt-3 space-y-3">{analysis.destaques.map((item, index) => <div key={index} className="rounded-xl border border-line p-4"><p className="text-sm text-ink">{item.texto}</p><p className="mt-2 text-xs text-muted">{item.indicador_ids.map((id) => analysis.evidencias[id]).join(" · ")}</p></div>)}</div></section>{analysis.conselhos?.length ? <section><h3 className="text-base font-bold text-ink">O que você pode fazer</h3><div className="mt-3 space-y-3">{analysis.conselhos.map((item, index) => <div key={index} className="rounded-xl bg-brand-soft/40 p-4"><p className="text-sm text-ink">{item.texto}</p><p className="mt-2 text-xs text-muted">{item.indicador_ids.map((id) => analysis.evidencias[id]).join(" · ")}</p></div>)}</div></section> : null}</>;
  if (isFullAnalysis(analysis)) return <><section><h3 className="text-base font-bold text-ink">Entenda sua agenda</h3><div className="mt-3 grid gap-3 md:grid-cols-2">{analysis.diagnosticos.map((item, index) => <div key={index} className="rounded-xl border border-line p-4"><h4 className="font-semibold capitalize text-ink">{item.categoria.replaceAll("_", " ")}</h4><p className="mt-2 text-sm text-ink">{item.texto}</p><p className="mt-2 text-xs text-muted">{item.indicador_ids.map((id) => analysis.evidencias[id]).join(" · ")}</p></div>)}</div></section><section className="grid gap-3 md:grid-cols-2"><div><h3 className="font-bold text-ink">Pontos positivos</h3>{analysis.pontos_positivos.map((item, index) => <p key={index} className="mt-2 text-sm text-ink">{item.texto} <span className="text-muted">{item.indicador_ids.map((id) => analysis.evidencias[id]).join(" · ")}</span></p>)}</div><div><h3 className="font-bold text-ink">O que pode melhorar</h3>{analysis.pontos_de_atencao.map((item, index) => <p key={index} className="mt-2 text-sm text-ink">{item.texto} <span className="text-muted">{item.indicador_ids.map((id) => analysis.evidencias[id]).join(" · ")}</span></p>)}</div></section><section><h3 className="text-base font-bold text-ink">Seu plano de melhoria</h3><p className="mt-1 text-xs text-muted">Ordenadas da mais importante para a menos importante. São sugestões baseadas na agenda; confirme com a sua realidade antes de agir.</p><ol className="mt-3 space-y-3">{analysis.recomendacoes_prioritarias.map((item) => { const extra = item as Partial<typeof item>; return <li key={item.prioridade} className="rounded-xl border border-line p-4"><div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wide"><span className="rounded-full bg-brand px-2.5 py-1 text-ink">Prioridade {item.prioridade}</span>{extra.categoria && <span className="rounded-full bg-brand-soft px-2.5 py-1 text-brand-ink">{categoryLabels[extra.categoria] ?? extra.categoria}</span>}{extra.prazo && <span className="rounded-full border border-line px-2.5 py-1 text-muted">{deadlineLabels[extra.prazo] ?? extra.prazo}</span>}{extra.esforco && <span className="rounded-full border border-line px-2.5 py-1 text-muted">{effortLabels[extra.esforco] ?? extra.esforco}</span>}</div><h4 className="mt-2 font-semibold text-ink">{item.titulo}</h4><p className="mt-2 text-sm text-ink">{item.diagnostico} {item.justificativa}</p><p className="mt-2 text-sm text-brand-ink"><strong>O que fazer:</strong> {item.acao_pratica}</p>{extra.passos && extra.passos.length > 0 && <ol className="mt-2 list-inside list-decimal space-y-1 text-sm text-ink">{extra.passos.map((step, stepIndex) => <li key={stepIndex}>{step}</li>)}</ol>}<p className="mt-2 text-xs text-muted">{item.indicador_ids.map((id) => analysis.evidencias[id]).join(" · ")}</p><p className="mt-2 text-xs text-muted">Antes de agir: {item.limitacoes} Acompanhe: {analysis.evidencias[item.indicador_acompanhamento_id]}.</p>{item.como_acompanhar && <p className="mt-2 text-sm text-ink"><strong>Como acompanhar:</strong> {item.como_acompanhar}</p>}{item.continuar_se && <p className="mt-2 text-sm text-ink"><strong>Continue se:</strong> {item.continuar_se}</p>}{item.rever_se && <p className="mt-2 text-sm text-ink"><strong>Reveja se:</strong> {item.rever_se}</p>}</li>; })}</ol></section></>;
  if (!isCurrentAnalysis(analysis)) return <><section><h3 className="text-base font-bold text-ink">Leitura e recomendações</h3><div className="mt-3 space-y-4">{analysis.sections.map((item, index) => <div key={index} className="rounded-xl border border-line p-4"><h4 className="font-bold text-ink">{item.title}</h4><p className="mt-2 text-sm leading-6 text-ink">{item.finding}</p><p className="mt-2 text-sm text-brand-ink"><strong>Ação:</strong> {item.action}</p><p className="mt-2 text-xs text-muted">{item.measurement}</p></div>)}</div></section><section><h3 className="text-base font-bold text-ink">Prioridades</h3><ol className="mt-3 list-inside list-decimal space-y-3">{analysis.priorities.map((item, index) => <li key={index} className="text-sm text-ink">{item.action}: {item.reason}</li>)}</ol></section></>;
  return <>
    <section><h3 className="text-base font-bold text-ink">Diagnóstico e evidências</h3><div className="mt-3 grid gap-3 md:grid-cols-2">{analysis.sections.map((section, index) => <div key={`${section.title}-${index}`} className="rounded-xl border border-line p-4"><h4 className="font-bold text-ink">{section.title}</h4>{section.findings.map((finding, findingIndex) => <div key={findingIndex} className="mt-3 text-sm leading-6"><p className="font-semibold text-ink">{finding.observation}</p><p className="text-muted">{finding.interpretation}</p><p className="mt-1 text-xs text-brand-ink">Fonte: {finding.evidence.join(", ")}</p></div>)}</div>)}</div></section>
    <section><h3 className="text-base font-bold text-ink">Plano de ação</h3><div className="mt-3 space-y-3">{[...analysis.actions].sort((a, b) => { const ia = analysis.priorities.findIndex((item) => item.actionId === a.id); const ib = analysis.priorities.findIndex((item) => item.actionId === b.id); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); }).map((action) => { const index = analysis.priorities.findIndex((item) => item.actionId === action.id); const priority = analysis.priorities[index]; return <div key={action.id} className="rounded-xl border border-line p-4"><p className="text-xs font-bold uppercase tracking-wide text-brand-ink">{index >= 0 ? `Prioridade ${index + 1}` : "Ação complementar"}</p><h4 className="mt-1 font-bold text-ink">{action.title}</h4>{priority && <p className="mt-2 text-sm text-muted">{priority.reason}</p>}<p className="mt-2 text-sm text-ink"><strong>Por quê:</strong> {action.why}</p><p className="mt-1 text-sm text-ink"><strong>Como fazer:</strong> {action.how}</p>{action.evidenceValues?.length ? <ul className="mt-2 list-inside list-disc text-xs text-muted">{action.evidenceValues.map((value, valueIndex) => <li key={valueIndex}>{value}</li>)}</ul> : null}<div className="mt-3 rounded-lg bg-brand-soft/40 p-3 text-xs leading-5 text-ink"><strong>Como medir:</strong> {action.measurement.indicator}. Numerador: {action.measurement.numerator}. Denominador: {action.measurement.denominator}. Período: {action.measurement.observationPeriod}. Revisão: {action.measurement.reviewAfter}.</div></div>; })}</div></section>
  </>;
}

export default function AnalisesPage({ previewOnly = false }: { previewOnly?: boolean }) {
  const panelFetch = usePanelFetch();
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [quota, setQuota] = useState<Quota | null>(null);
  const [currentStatistics, setCurrentStatistics] = useState<IntelligencePayload | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  const [pixPurchase, setPixPurchase] = useState<PixPurchase | null>(null);

  const loadList = useCallback(async (nextPage: number, append = false) => {
    const response = await panelFetch(`/api/painel/analises?page=${nextPage}`);
    const body = await readAnalysisResponse<{ reports: ReportSummary[]; hasMore: boolean; quota: Quota; currentStatistics?: IntelligencePayload }>(response, "Não foi possível carregar o histórico.");
    setReports((current) => append ? [...current, ...body.reports] : body.reports);
    setHasMore(body.hasMore);
    setPage(nextPage);
    setQuota(body.quota);
    setCurrentStatistics(body.currentStatistics || null);
  }, [panelFetch]);

  const openReport = useCallback(async (id: string) => {
    setOpening(true);
    setError("");
    try {
      const response = await panelFetch(`/api/painel/analises?id=${encodeURIComponent(id)}`);
      const body = await readAnalysisResponse<{ report: Report }>(response, "Não foi possível abrir o relatório.");
      setReport(body.report);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível abrir o relatório.");
    } finally { setOpening(false); }
  }, [panelFetch]);

  useEffect(() => {
    let active = true;
    loadList(1).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Não foi possível carregar o histórico."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadList]);

  useEffect(() => {
    if (previewOnly) return;
    let active = true;
    const check = async () => {
      try {
        const response = await panelFetch(`/api/painel/analises/purchase${pixPurchase?.id ? `?id=${encodeURIComponent(pixPurchase.id)}` : ""}`);
        const body = await readAnalysisResponse<PixPurchase | { purchase: null }>(response, "Não foi possível consultar o Pix.");
        if (!active || "purchase" in body) return;
        setPixPurchase(body);
        if (body.reportId) { await openReport(body.reportId); await loadList(1); setPixPurchase(null); }
      } catch { /* Próxima consulta retoma o acompanhamento. */ }
    };
    void check();
    if (pixPurchase && !["pending", "paid", "reserved"].includes(pixPurchase.status)) return () => { active = false; };
    const timer = window.setInterval(() => void check(), 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [panelFetch, pixPurchase?.id, pixPurchase?.status, previewOnly, openReport, loadList]);

  async function generate(type: AnalysisKind) {
    setGenerating(true);
    setError("");
    try {
      const response = await panelFetch("/api/painel/analises", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type }) });
      const body = await readAnalysisResponse<{ id: string }>(response, "Não foi possível gerar a análise.");
      await Promise.all([openReport(body.id), loadList(1)]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível gerar a análise.");
    } finally { setGenerating(false); }
  }

  async function purchase() {
    setPurchasing(true);
    setError("");
    try {
      const key = sessionStorage.getItem("folhaagenda-analysis-checkout-key") || crypto.randomUUID().replaceAll("-", "");
      sessionStorage.setItem("folhaagenda-analysis-checkout-key", key);
      const response = await panelFetch("/api/painel/analises/purchase", { method: "POST", headers: { "Idempotency-Key": key } });
      const body = await readAnalysisResponse<PixPurchase>(response, "Não foi possível iniciar a compra.");
      setPixPurchase(body);
      sessionStorage.removeItem("folhaagenda-analysis-checkout-key");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível iniciar a compra.");
    } finally { setPurchasing(false); }
  }

  return <div className="mx-auto max-w-6xl space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-xs font-bold uppercase tracking-widest text-brand-ink">Gestão do estabelecimento</p><h1 className="mt-2 text-2xl font-bold text-ink">Entenda sua agenda</h1><p className="mt-2 max-w-2xl text-sm text-muted">A inteligência artificial analisa os dados da sua agenda, ajuda a identificar padrões e sugere próximos passos. Cada relatório guarda os dados de quando foi criado.</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void generate("simple")} disabled={previewOnly || generating || opening || !quota?.freeAvailable} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-brand px-5 py-3 text-sm font-bold text-brand-ink disabled:opacity-60"><Sparkles className="h-4 w-4" />{generating ? "Analisando…" : "Análise simples grátis"}</button>{(quota?.paidCredits ?? 0) > 0 ? <button type="button" onClick={() => void generate("full")} disabled={previewOnly || generating || opening} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-ink hover:bg-brand-dark disabled:opacity-60"><Sparkles className="h-4 w-4" />Gerar análise completa ({quota?.paidCredits} {quota?.paidCredits === 1 ? "crédito" : "créditos"})</button> : <button type="button" onClick={() => void purchase()} disabled={previewOnly || purchasing || !quota?.purchasesEnabled} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-ink hover:bg-brand-dark disabled:opacity-60"><Lock className="h-4 w-4" />{!quota ? "Análise completa" : quota.purchasesEnabled ? purchasing ? "Criando cobrança…" : `Análise completa · ${money(quota.extraPriceCents)}` : "Análise completa · em breve"}</button>}</div>
    </header>
    {previewOnly && <p className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-900">O relatório salvo é um exemplo com dados fictícios. Os indicadores atuais mostram a agenda deste ambiente. A geração e a compra estão indisponíveis nesta prévia.</p>}
    {currentStatistics && <section className="rounded-2xl border border-line bg-white p-5" aria-label="Indicadores atuais da agenda"><h2 className="text-base font-bold text-ink">Indicadores atuais da agenda</h2><p className="mt-1 text-xs text-muted">Calculados no servidor para {currentStatistics.period}, independentemente da IA. Valores de atendimentos concluídos são estimativas.</p><div className="mt-3 grid gap-3 sm:grid-cols-3">{["bookings", "completed", "no_show_rate", "cancellation_rate", "estimated_completed_value", "estimated_value_per_completed_hour"].map((id) => { const item = currentStatistics.indicators.find((indicator) => indicator.id === id); if (!item) return null; const value = item.unit === "cents" || item.unit === "cents_per_hour" ? money(item.value) : item.unit === "percent" ? `${number.format(item.value)}% (${number.format(item.numerator)} de ${number.format(item.denominator)} marcações)` : number.format(item.value); return <div key={id} className="rounded-xl bg-brand-soft/40 p-3"><p className="text-xs text-muted">{item.label}</p><p className="mt-1 font-bold text-ink">{value}</p></div>; })}</div>{currentStatistics.opportunities.length > 0 && <div className="mt-4 grid gap-2 sm:grid-cols-3">{currentStatistics.opportunities.map((item) => <div key={item.id} className="rounded-xl border border-line p-3"><h3 className="text-sm font-semibold text-ink">{item.title}</h3><p className="mt-1 text-xs text-muted">{item.indicatorIds.map((id) => { const indicator = currentStatistics.indicators.find((candidate) => candidate.id === id); return indicator ? `${indicator.label}: ${indicator.value}` : ""; }).join(" · ")}</p><p className="mt-1 text-xs text-muted">{item.limitation}</p></div>)}</div>}</section>}
    <p className="rounded-xl border border-line bg-white p-4 text-xs leading-5 text-muted">A análise usa dados resumidos da agenda, sem nomes ou contatos de clientes, profissionais ou serviços. Valores de atendimentos concluídos são estimativas, não representam pagamentos recebidos nem lucro.</p>
    {!previewOnly && quota && <section className="rounded-xl border border-line bg-white p-4 text-sm text-ink" aria-label="Análises disponíveis">
      <p className="font-semibold">Mês {quota.month}: {quota.freeAvailable ? "1 análise simples gratuita disponível" : "análise simples gratuita utilizada"} · {quota.paidCredits} {quota.paidCredits === 1 ? "análise completa disponível" : "análises completas disponíveis"}</p>
      <p className="mt-1 text-xs text-muted">Você pode fazer uma análise rápida gratuita por mês. A análise completa custa {money(quota.extraPriceCents)} por Pix e inclui gráficos, uma leitura detalhada da agenda e sugestões práticas.</p>
      {quota.paidCredits === 0 && <ul className="mt-3 grid gap-2 text-xs text-ink sm:grid-cols-3"><li className="rounded-lg bg-brand-soft/50 p-3"><strong>Gráficos visuais</strong><br />Comparação com o período anterior, dias, horários e mapa de movimento.</li><li className="rounded-lg bg-brand-soft/50 p-3"><strong>Diagnóstico completo</strong><br />Pontos positivos, pontos de atenção e limites dos dados.</li><li className="rounded-lg bg-brand-soft/50 p-3"><strong>Recomendações</strong><br />Até três ações com passos, prazo e esforço.</li></ul>}
      {quota.purchasesEnabled && <button type="button" onClick={() => void purchase()} disabled={purchasing} className="mt-3 min-h-11 rounded-xl border border-brand px-4 text-sm font-semibold text-brand-ink disabled:opacity-60">{purchasing ? "Criando cobrança…" : `Comprar análise completa por ${money(quota.extraPriceCents)}`}</button>}

    </section>}
    {generating && <p role="status" className="flex items-center gap-2 rounded-xl bg-brand-soft/40 p-4 text-sm font-semibold text-ink"><span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" aria-hidden="true" />Análise sendo feita. Aguarde um momento.</p>}
    {pixPurchase && <section className="rounded-xl border border-brand bg-brand-soft/40 p-5" aria-live="polite">
      <h2 className="font-bold text-ink">{pixPurchase.status === "pending" ? "Aguardando pagamento Pix" : pixPurchase.status === "paid" || pixPurchase.status === "reserved" ? "Pagamento aprovado. Análise sendo feita" : "Situação do pagamento"}</h2>
      {pixPurchase.status === "pending" && pixPurchase.qrCode && <div className="mt-3 space-y-3">
        {pixPurchase.qrCodeBase64 && /^[A-Za-z0-9+/=]+$/.test(pixPurchase.qrCodeBase64) && <img src={`data:image/png;base64,${pixPurchase.qrCodeBase64}`} alt="QR Code Pix da análise avançada" className="h-48 w-48" />}
        <p className="break-all text-xs text-ink">{pixPurchase.qrCode}</p>
        <button type="button" onClick={() => void navigator.clipboard.writeText(pixPurchase.qrCode || "").catch(() => setError("Não foi possível copiar o Pix."))} className="min-h-11 rounded-lg bg-brand px-4 font-semibold text-ink">Copiar código Pix</button>
      </div>}
      {(pixPurchase.status === "paid" || pixPurchase.status === "reserved") && <p className="mt-2 flex items-center gap-2 text-sm text-ink"><span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" aria-hidden="true" />Você pode aguardar nesta página. O relatório abrirá quando estiver pronto.</p>}
      {(pixPurchase.status === "failed" || pixPurchase.status === "refunded") && <p className="mt-2 text-sm text-ink">{pixPurchase.status === "refunded" ? "Pagamento estornado. Esta compra não pode gerar uma nova análise." : "Este Pix não foi aprovado. Você pode iniciar outra compra."}</p>}
      {pixPurchase.reportStatus === "failed" && <p className="mt-2 text-sm text-ink">O pagamento continua válido. {pixPurchase.generationAttempts && pixPurchase.generationAttempts >= 3 ? "Você pode tentar gerar a análise novamente." : "A análise será tentada novamente."}</p>}
      {pixPurchase.status === "paid" && (pixPurchase.generationAttempts || 0) >= 3 && <button type="button" className="mt-3 min-h-11 rounded-lg bg-brand px-4 font-semibold text-ink" onClick={() => void panelFetch("/api/painel/analises/purchase/retry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: pixPurchase.id }) }).then((response) => readAnalysisResponse(response, "Não foi possível reiniciar a análise.")).then(() => setPixPurchase({ ...pixPurchase, generationAttempts: 0, reportStatus: null })).catch((cause) => setError(cause instanceof Error ? cause.message : "Não foi possível reiniciar a análise."))}>Tentar análise novamente</button>}
    </section>}
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-danger">{error}</p>}
    <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="h-fit rounded-2xl border border-line bg-white p-4"><h2 className="text-sm font-bold text-ink">Relatórios salvos</h2>
        {loading ? <p className="mt-3 text-sm text-muted">Carregando…</p> : reports.length === 0 ? <p className="mt-3 text-sm text-muted">Nenhum relatório gerado ainda.</p> : <div className="mt-3 space-y-2">{reports.map((item) => <button key={item.id} type="button" onClick={() => void openReport(item.id)} disabled={opening} aria-current={report?.id === item.id ? "true" : undefined} className={`w-full rounded-xl border p-3 text-left text-sm hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${report?.id === item.id ? "border-brand bg-brand-soft" : "border-line"}`}><span className="block font-bold text-ink">{item.report_type === "simple" ? "Simples" : item.report_type === "full" ? "Completa" : "Anterior"} · {date(item.period_start)} a {date(item.period_end)}</span><span className="mt-1 block text-xs text-muted">Gerado em {new Date(item.created_at).toLocaleDateString("pt-BR")}</span></button>)}</div>}
        {hasMore && <button type="button" onClick={() => void loadList(page + 1, true).catch(() => setError("Não foi possível carregar mais relatórios."))} className="mt-3 min-h-10 w-full rounded-xl border border-line text-xs font-semibold text-ink">Carregar mais</button>}
      </aside>
      <div>{opening ? <p className="rounded-2xl border border-line bg-white p-8 text-sm text-muted">Abrindo relatório…</p> : report ? <article id="ai-report" className="space-y-6 rounded-2xl border border-line bg-white p-5 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-widest text-brand-ink">FolhaAgenda · análise do estabelecimento</p><h2 className="mt-2 text-xl font-bold text-ink">{report.model === "simulated-fixture" ? "Relatório simulado · dados fictícios" : "Relatório de gestão"}</h2><p className="mt-1 text-sm text-muted">{date(report.snapshot.period.start)} a {date(report.snapshot.period.end)} · {report.timezone}</p></div><button type="button" onClick={() => window.print()} className="print-hide inline-flex min-h-10 items-center gap-2 rounded-xl border border-line px-4 text-sm font-semibold text-ink hover:bg-canvas"><FileDown className="h-4 w-4" />Salvar em PDF</button></div>
        <section><h3 className="text-base font-bold text-ink">Como foi sua agenda</h3><p className="mt-2 whitespace-pre-line text-sm leading-7 text-ink">{isSimpleAnalysis(report.analysis) ? report.analysis.resumo : isFullAnalysis(report.analysis) ? report.analysis.resumo_executivo : report.analysis.summary}</p></section>
        {isSimpleAnalysis(report.analysis) && <DecisionReport analysis={report.analysis} />}
        <details className="print-details"><summary className="cursor-pointer font-semibold text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Ver dados da agenda</summary><section className="mt-3"><h3 className="text-base font-bold text-ink">Números do período</h3><div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{[["Agendamentos não cancelados", indicatorText(report, "bookings")], ["Atendimentos concluídos", indicatorText(report, "completed")], ["Faltas", indicatorText(report, "no_show_rate")], ["Cancelamentos", indicatorText(report, "cancellation_rate")], ["Valor concluído estimado", indicatorText(report, "estimated_completed_value")], ["Valor estimado por hora agendada", indicatorText(report, "estimated_value_per_completed_hour")], ["Período anterior · agendamentos", indicatorText(report, "previous_bookings")]].map(([label, value]) => <div key={label} className="rounded-xl bg-brand-soft/40 p-3"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-lg font-bold text-ink">{value}</p></div>)}</div><p className="mt-2 text-xs text-muted">Faltas / agendamentos não cancelados; cancelamentos / todas as marcações. O dia atual pode estar incompleto. Valor estimado não é receita recebida. A duração é a cadastrada no agendamento.</p></section></details>
        {isFullAnalysis(report.analysis) && report.analysis.recomendacoes_prioritarias[0] && <section className="rounded-xl bg-brand-soft/40 p-4"><h3 className="font-bold text-ink">Por onde começar</h3><p className="mt-2 text-sm text-ink">{report.analysis.recomendacoes_prioritarias[0].titulo}</p></section>}
        {isFullAnalysis(report.analysis) ? <ReportCharts report={report} analysis={report.analysis} /> : <details className="print-details"><summary className="cursor-pointer font-semibold text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Ver detalhes da agenda</summary>
        <section><h3 className="text-base font-bold text-ink">Serviços</h3><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm"><thead><tr className="border-b border-line text-xs text-muted"><th className="py-2">Serviço</th><th>Agendamentos</th><th>Concluídos</th><th>Valor estimado</th><th>Valor por hora agendada</th></tr></thead><tbody>{report.snapshot.services.map((item, index) => <tr key={`${item.name}-${index}`} className="border-b border-line/50"><th className="py-2 font-semibold">{item.name}</th><td>{item.bookings}</td><td>{item.completed}</td><td>{money(item.completedValueCents)}</td><td>{indicatorText(report, `service_${index}_estimated_value_per_hour`)}</td></tr>)}</tbody></table></div><p className="mt-2 text-xs text-muted">Valor por hora usa a duração cadastrada dos atendimentos concluídos; não representa lucro ou tempo efetivamente trabalhado.</p></section>
        <section><h3 className="text-base font-bold text-ink">Dias e horários</h3><p className="mt-2 text-xs text-muted">Distribuição de agendamentos registrados; não mede disponibilidade ou taxa de ocupação.</p><div className="mt-3 flex flex-wrap gap-2">{report.snapshot.weekdays.map((item) => <span key={item.day} className="rounded-full bg-brand-soft px-3 py-2 text-xs font-semibold text-ink">{item.day}: {item.bookings}</span>)}</div><div className="mt-3 flex flex-wrap gap-2">{report.snapshot.hours.filter((item) => item.bookings > 0).map((item) => <span key={item.hour} className="rounded-full border border-line px-3 py-2 text-xs font-semibold text-ink">{String(item.hour).padStart(2, "0")}h: {item.bookings}</span>)}</div></section>
        {report.snapshot.movementHeatmap && <section><h3 className="text-base font-bold text-ink">Mapa de movimento</h3><p className="mt-1 text-xs text-muted">Agendamentos iniciados por dia e hora nos últimos 30 dias. Células vazias podem representar dias fechados; isto não mede ocupação.</p><div className="mt-3 overflow-x-auto"><table className="min-w-[960px] border-separate border-spacing-1 text-center text-xs"><thead><tr><th scope="col" className="px-2 text-left">Dia</th>{report.snapshot.hours.map((item) => <th scope="col" key={item.hour} className="w-8">{String(item.hour).padStart(2, "0")}</th>)}</tr></thead><tbody>{report.snapshot.weekdays.map((day, weekday) => <tr key={day.day}><th scope="row" className="pr-2 text-left font-semibold">{day.day}</th>{report.snapshot.movementHeatmap?.filter((cell) => cell.weekday === weekday).map((cell) => <td key={cell.hour} title={`${day.day}, ${String(cell.hour).padStart(2, "0")}h: ${cell.bookings} agendamentos`} className={`rounded p-1 ${cell.bookings > 0 ? "bg-brand-soft text-ink" : "bg-canvas text-muted"}`}>{cell.bookings || "·"}</td>)}</tr>)}</tbody></table></div></section>}
        <section><h3 className="text-base font-bold text-ink">Profissionais</h3><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead><tr className="border-b border-line text-xs text-muted"><th className="py-2">Profissional</th><th>Agendamentos</th><th>Concluídos</th><th>Faltas</th><th>Valor estimado</th><th>Principais serviços e horários</th></tr></thead><tbody>{report.snapshot.professionals.map((item, index) => <tr key={`${item.name}-${index}`} className="border-b border-line/50"><th className="py-2 font-semibold">{item.name}</th><td>{item.bookings}</td><td>{item.completed}</td><td>{item.no_show}</td><td>{money(item.completedValueCents)}</td><td className="max-w-48 py-2 text-xs text-muted">{item.topServices.map((service) => `${service.name} (${service.bookings})`).join(", ") || "—"}<br />{item.topHours.map((hour) => `${String(hour.hour).padStart(2, "0")}h (${hour.bookings})`).join(", ")}</td></tr>)}</tbody></table></div><p className="mt-2 text-xs text-muted">Diferenças entre profissionais podem refletir jornadas, serviços e disponibilidade distintos.</p></section>
        </details>}
        {!isSimpleAnalysis(report.analysis) && <DecisionReport analysis={report.analysis} />}
        <section className="border-t border-line pt-4"><h3 className="text-sm font-bold text-ink">O que os dados não mostram</h3><p className="mt-2 whitespace-pre-line text-xs leading-5 text-muted">{isFullAnalysis(report.analysis) ? report.analysis.limitacoes_dos_dados.join(" · ") : isSimpleAnalysis(report.analysis) ? "Esta leitura considera apenas os dados disponíveis na agenda." : report.analysis.caveats}</p><p className="mt-2 text-xs leading-5 text-muted">Os dados mostram a agenda no momento em que o relatório foi criado. Alterações posteriores não atualizam este relatório. Valores estimados não comprovam pagamentos nem lucro.</p></section>
      </article> : <div className="rounded-2xl border border-line bg-white p-8 text-center text-sm text-muted">Gere uma análise ou escolha um relatório salvo para começar.</div>}</div>
    </div>
    <style jsx global>{`@media print { body * { visibility: hidden !important; } #ai-report, #ai-report * { visibility: visible !important; } #ai-report { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; padding: 0 !important; border: 0 !important; } #ai-report .print-hide { display: none !important; } #ai-report section, #ai-report tr { break-inside: avoid; } #ai-report details.print-details > * { display: block !important; visibility: visible !important; } #ai-report details.print-details summary { display: none !important; } }`}</style>
  </div>;
}
