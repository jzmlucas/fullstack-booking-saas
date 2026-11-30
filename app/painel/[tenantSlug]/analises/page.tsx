import { ArrowRight, CalendarCheck2, Lightbulb, Sparkles } from "lucide-react";
import { localAnalysisPreviewAllowed } from "@/lib/ai-analysis-local-preview";
import AnalysisWorkspace from "./analysis-workspace";

export default async function AnalisesPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  if (process.env.AI_ANALYSIS_ENABLED === "true") return <AnalysisWorkspace />;
  if (localAnalysisPreviewAllowed(tenantSlug)) return <AnalysisWorkspace previewOnly />;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="rounded-2xl border border-line bg-white p-6 sm:p-8">
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
          <Sparkles aria-hidden="true" className="h-6 w-6" />
        </div>
        <p className="text-xs font-bold uppercase tracking-widest text-brand-ink">Gestão do estabelecimento</p>
        <h1 className="mt-2 text-2xl font-bold text-ink">Análise inteligente da sua agenda</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">
          A inteligência artificial ajuda a encontrar padrões nos agendamentos e sugere caminhos para melhorar a rotina do seu negócio.
          A geração com os seus dados ainda está em preparação.
        </p>
        <button
          type="button"
          disabled
          aria-describedby="analysis-availability"
          className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-soft px-5 py-3 text-sm font-bold text-brand-ink opacity-75"
        >
          <Sparkles aria-hidden="true" className="h-4 w-4" />
          Gerar análise · Em breve
        </button>
        <p id="analysis-availability" className="mt-2 text-xs text-muted">
          Nenhuma análise será gerada ou salva por enquanto.
        </p>
      </header>

      <section aria-labelledby="analysis-example-title" className="rounded-2xl border border-line bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-brand-ink">Prévia do relatório</p>
            <h2 id="analysis-example-title" className="mt-2 text-xl font-bold text-ink">Como a análise pode ajudar</h2>
          </div>
          <span className="rounded-full border border-line bg-canvas px-3 py-1 text-xs font-semibold text-muted">
            Exemplo hipotético
          </span>
        </div>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
          Os números abaixo são apenas ilustrativos. Eles não representam os agendamentos do seu estabelecimento.
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-brand-soft/40 p-4">
            <p className="text-xs text-muted">Agendamentos no período</p>
            <p className="mt-1 text-2xl font-bold text-ink">40</p>
          </div>
          <div className="rounded-xl bg-brand-soft/40 p-4">
            <p className="text-xs text-muted">Faltas registradas</p>
            <p className="mt-1 text-2xl font-bold text-ink">8</p>
          </div>
          <div className="rounded-xl bg-brand-soft/40 p-4">
            <p className="text-xs text-muted">Agendamentos às terças</p>
            <p className="mt-1 text-2xl font-bold text-ink">12</p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-line p-5">
            <div className="flex items-center gap-2 text-brand-ink">
              <CalendarCheck2 aria-hidden="true" className="h-5 w-5" />
              <h3 className="font-bold">Leitura dos dados</h3>
            </div>
            <p className="mt-3 text-sm leading-6 text-ink">
              Neste exemplo, 8 dos 40 agendamentos terminaram em falta: 20% do total.
              A terça concentrou 12 agendamentos. Esses sinais ajudam a escolher o que acompanhar primeiro.
            </p>
          </div>
          <div className="rounded-xl border border-line p-5">
            <div className="flex items-center gap-2 text-brand-ink">
              <Lightbulb aria-hidden="true" className="h-5 w-5" />
              <h3 className="font-bold">Ação sugerida</h3>
            </div>
            <p className="mt-3 text-sm leading-6 text-ink">
              Verifique em quais dias e horários ocorrem mais faltas e teste uma confirmação antecipada
              para esses agendamentos. Depois, compare os períodos para avaliar se a mudança ajudou.
            </p>
          </div>
        </div>

        <p className="mt-5 flex items-start gap-2 text-xs leading-5 text-muted">
          <ArrowRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-brand-ink" />
          A análise interpreta dados da agenda e propõe próximos passos. A distribuição de agendamentos não mede
          disponibilidade ou ocupação, e as sugestões devem ser conferidas antes de tomar decisões.
        </p>
      </section>
    </div>
  );
}
