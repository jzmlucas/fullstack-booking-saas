"use client";
import { usePanelFetch, usePanelPath } from "@/lib/panel-client";

import { formatBRL } from "@/lib/utils";
import { OnboardingSummary } from "@/components/features/panel/dashboard/onboarding-summary";
import { MetricCard } from "@/components/features/panel/dashboard/metric-card";
import { AnalyticsCharts } from "@/components/features/panel/dashboard/analytics-charts/AnalyticsCharts";
import { TodayAgenda } from "@/components/features/panel/dashboard/today-agenda";
import {
    ArrowUpRight,
    Briefcase,
    Calendar,
    Check,
    ChevronRight,
    Link2,
    Plus,
    Users,
    Wallet,
} from "lucide-react";
import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";

function localDateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function initialFilters() {
  const end = new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - 29);
  return { start: localDateInputValue(start), end: localDateInputValue(end), minValue: "", maxValue: "" };
}

function getStatusBadge(status?: string, accessState?: string, daysRemaining?: number | null) {
  const state = accessState || status || "active";
  if (state === "trialing") {
    return {
      label: daysRemaining !== null && daysRemaining !== undefined ? `Teste (${daysRemaining}d)` : "Teste gratuito",
      style: "bg-blue-50 text-blue-700",
      dot: "bg-blue-500",
    };
  }
  if (state === "active") {
    return {
      label: "Ativo",
      style: "bg-success-soft text-success-dark",
      dot: "bg-success",
    };
  }
  if (state === "past_due") {
    return {
      label: "Pagamento pendente",
      style: "bg-amber-50 text-amber-800",
      dot: "bg-amber-500",
    };
  }
  if (state === "suspended") {
    return {
      label: "Suspenso",
      style: "bg-red-50 text-danger",
      dot: "bg-danger",
    };
  }
  if (state === "canceled") {
    return {
      label: "Cancelado",
      style: "bg-slate-100 text-slate-700",
      dot: "bg-slate-500",
    };
  }
  return {
    label: "Ativo",
    style: "bg-success-soft text-success-dark",
    dot: "bg-success",
  };
}

export default function MetricasPage() {
  const panelPath = usePanelPath();
  const panelFetch = usePanelFetch();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [userName, setUserName] = useState("você");
  const [tenantSlug, setTenantSlug] = useState("");
  const [draftFilters, setDraftFilters] = useState(initialFilters);
  const [filters, setFilters] = useState(initialFilters);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    async function load() {
      try {
        setLoading(true);
        const params = new URLSearchParams({ start: filters.start, end: filters.end });
        if (filters.minValue) params.set("minValue", filters.minValue);
        if (filters.maxValue) params.set("maxValue", filters.maxValue);
        const [dashRes, authRes] = await Promise.all([
          panelFetch(`/api/painel/dashboard?${params.toString()}`, { cache: "no-store" }),
          panelFetch("/api/painel/auth", { cache: "no-store" }),
        ]);
        const json = await dashRes.json();
        const auth = await authRes.json();
        if (!dashRes.ok) throw new Error(json.error || "Não foi possível carregar as métricas.");
        setData(json);
        setLoadError("");
        if (auth?.user?.name) {
          setUserName(auth.user.name.split(" ")[0]);
        }
        if (auth?.tenant?.slug) {
          setTenantSlug(auth.tenant.slug);
        }
      } catch (err) {
        console.error(err);
        setLoadError(err instanceof Error ? err.message : "Não foi possível carregar as métricas.");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [panelFetch, filters]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFilters({ ...draftFilters });
  }

  function resetFilters() {
    const defaults = initialFilters();
    setDraftFilters(defaults);
    setFilters(defaults);
  }

  function applyPeriodPreset(days: "today" | 7 | 30 | "month") {
    const end = new Date();
    const start = new Date(end);
    if (days === "today") start.setHours(0, 0, 0, 0);
    else if (days === "month") start.setDate(1);
    else start.setDate(start.getDate() - (days - 1));
    const next = { ...draftFilters, start: localDateInputValue(start), end: localDateInputValue(end) };
    setDraftFilters(next);
    setFilters(next);
  }

  if (loading && !data) {
    return (
      <div className="py-16 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-t-2 border-brand" />
      </div>
    );
  }

  if (!data) {
    return <div className="mx-auto max-w-xl py-16 text-center"><p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-danger">{loadError || "Não foi possível carregar as métricas."}</p><button type="button" onClick={() => setFilters((value) => ({ ...value }))} className="mt-4 rounded-xl bg-brand px-4 py-2 text-sm font-bold text-ink">Tentar novamente</button></div>;
  }

  const { metrics, topServices, clubMetrics } = data;
  const greeting =
    new Date().getHours() < 12
      ? "Bom dia"
      : new Date().getHours() < 18
        ? "Boa tarde"
        : "Boa noite";
  const revenueChangePercent = metrics.previousTotalRevenueCents > 0
    ? Math.round(((metrics.totalRevenueCents - metrics.previousTotalRevenueCents) / metrics.previousTotalRevenueCents) * 100)
    : null;

  return (
    <div>
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-ink md:text-3xl">
            Visão geral
          </h1>
          <p className="mt-1.5 text-sm text-muted">
            {greeting}, {userName}. Acompanhe sua agenda e os indicadores do estabelecimento.
          </p>
        </div>
        <Link
          href={`${panelPath("/painel/agenda")}?novo=1`}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-brand transition hover:bg-brand-dark"
        >
          <Plus className="h-4 w-4" />
          Novo agendamento
        </Link>
      </div>
      <p className="mt-3 text-xs font-medium text-muted">{new Date().toLocaleDateString("pt-BR", { timeZone: data.timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
      <OnboardingSummary />
      {loadError && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-danger">{loadError}</p>}
      <form onSubmit={applyFilters} className="mt-5 rounded-2xl border border-line bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap gap-2" aria-label="Períodos rápidos">
          {([{ label: "Hoje", value: "today" }, { label: "7 dias", value: 7 }, { label: "30 dias", value: 30 }, { label: "Este mês", value: "month" }] as const).map((preset) => <button key={preset.label} type="button" onClick={() => applyPeriodPreset(preset.value)} className="min-h-9 rounded-full border border-line px-3 text-xs font-semibold text-muted hover:border-brand/50 hover:bg-brand-soft hover:text-brand-ink">{preset.label}</button>)}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-36 flex-1 text-xs font-semibold text-muted">De<input type="date" value={draftFilters.start} max={draftFilters.end} onChange={e => setDraftFilters(v => ({ ...v, start: e.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" /></label>
          <label className="min-w-36 flex-1 text-xs font-semibold text-muted">Até<input type="date" value={draftFilters.end} min={draftFilters.start} onChange={e => setDraftFilters(v => ({ ...v, end: e.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" /></label>
          <label className="min-w-32 flex-1 text-xs font-semibold text-muted">Valor mínimo (R$)<input type="number" min="0" step="0.01" value={draftFilters.minValue} onChange={e => setDraftFilters(v => ({ ...v, minValue: e.target.value }))} placeholder="Sem mínimo" className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" /></label>
          <label className="min-w-32 flex-1 text-xs font-semibold text-muted">Valor máximo (R$)<input type="number" min="0" step="0.01" value={draftFilters.maxValue} onChange={e => setDraftFilters(v => ({ ...v, maxValue: e.target.value }))} placeholder="Sem máximo" className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink" /></label>
          <button type="submit" className="inline-flex h-11 items-center justify-center rounded-xl bg-brand px-5 text-sm font-bold text-ink transition hover:bg-brand-dark">Aplicar filtros</button>
          <button type="button" onClick={resetFilters} className="inline-flex h-11 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink hover:bg-canvas">Limpar valores</button>
        </div>
        <p className="mt-3 text-xs text-muted">Agendamentos, receita estimada, faltas, serviços e comissões usam o período selecionado. A agenda e os indicadores do clube mostram o estado de hoje.</p>
      </form>
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 2xl:grid-cols-5 lg:gap-4">
        <MetricCard
          label="Agendamentos no período"
          value={String(metrics.totalAppointmentsCount ?? 0)}
          hint={`${metrics.confirmedCount ?? 0} confirmados · ${metrics.completedCount ?? 0} concluídos · ${metrics.cancelledCount ?? 0} cancelados${metrics.appointmentChangePercent === null || metrics.appointmentChangePercent === undefined ? "" : ` · ${metrics.appointmentChangePercent > 0 ? "+" : ""}${metrics.appointmentChangePercent}% vs período anterior`}`}
          icon={Calendar}
        />
        <MetricCard
          label="Valor concluído estimado"
          value={formatBRL(metrics.totalRevenueCents)}
          hint={`Preços dos atendimentos concluídos; não confirma recebimento${revenueChangePercent === null ? "" : ` · ${revenueChangePercent > 0 ? "+" : ""}${revenueChangePercent}% vs período anterior`}`}
          icon={Wallet}
        />
        <MetricCard
          label="Clientes atendidos"
          value={String(metrics.uniqueCustomersAttended ?? 0)}
          hint={`${metrics.newCustomersAttended ?? 0} novos · ${metrics.returningCustomersAttended ?? 0} recorrentes no histórico`}
          icon={Users}
        />
        <MetricCard
          label="Faltas registradas"
          value={metrics.noShowCount ? String(metrics.noShowCount) : "—"}
          hint={metrics.noShowCount ? `Taxa de ${metrics.noShowRate}` : "Sem faltas registradas no período"}
          icon={Check}
        />
        <MetricCard
          label="Valor futuro previsto"
          value={formatBRL(metrics.estimatedUpcomingRevenueCents)}
          hint={`${metrics.upcomingConfirmedCount ?? 0} horários futuros confirmados`}
          icon={ArrowUpRight}
        />
      </div>

      {(clubMetrics?.activeSubscribers > 0 || clubMetrics?.pendingSubscribers > 0) && <Link href={panelPath("/painel/clubes")} className="mt-3 flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white px-4 py-3 transition hover:border-brand/40 sm:px-5">
        <span className="text-sm font-semibold text-ink">Clube de assinaturas</span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"><span><strong className="text-ink">{clubMetrics.activeSubscribers}</strong> assinantes ativos</span>{clubMetrics.pendingSubscribers > 0 && <span><strong className="text-ink">{clubMetrics.pendingSubscribers}</strong> aguardando pagamento</span>}<span className="inline-flex items-center gap-1 font-bold text-brand-ink">Ver clube <ChevronRight className="h-3.5 w-3.5" /></span></span>
      </Link>}

      <div className="mt-4 grid gap-3 sm:gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(320px,0.8fr)]">
        <TodayAgenda appointments={data.todayAppointments || []} timeZone={data.timeZone || "America/Sao_Paulo"} />

        <div className="rounded-2xl border border-line bg-white p-4 sm:p-5">
          <div className="font-semibold text-ink">Ações rápidas</div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {[
              {
                label: "Novo agendamento",
                href: `${panelPath("/painel/agenda")}?novo=1`,
                icon: Plus,
                color: "bg-brand text-white",
              },
              {
                label: "Clientes",
                href: panelPath("/painel/clientes"),
                icon: Users,
                color: "bg-brand-soft text-brand-ink",
              },
              {
                label: "Serviços",
                href: panelPath("/painel/servicos"),
                icon: Briefcase,
                color: "bg-brand-soft text-brand-ink",
              },
              {
                label: "Página pública",
                href: tenantSlug ? `/${tenantSlug}` : panelPath("/painel/configuracoes"),
                target: tenantSlug ? "_blank" : undefined,
                icon: Link2,
                color: "bg-brand-soft text-brand-ink",
              },
            ].map((a) => (
              <Link
                key={a.label}
                href={a.href}
                target={a.target}
                className="group flex min-h-24 flex-col items-start justify-between rounded-xl border border-line p-3 text-left transition hover:-translate-y-0.5 hover:border-brand/30 hover:shadow-sm"
              >
                <span className={`grid h-8 w-8 place-items-center rounded-lg ${a.color}`}>
                  <a.icon className="h-4 w-4" />
                </span>
                <span className="text-xs font-semibold leading-tight text-ink">{a.label}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>

      <details className="mt-5 rounded-2xl border border-line bg-white p-4 sm:p-5">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">Ver análises detalhadas</summary>
        <div className="pt-4">
          <AnalyticsCharts
            periodSeries={data.periodSeries || []}
            services={topServices || []}
            professionals={data.professionalCommissions || []}
          />

      {/* Eixo 2: Demonstrativo de Comissões e Repasses por Profissional */}
      {Array.isArray(data.professionalCommissions) && data.professionalCommissions.length > 0 && (
        <div className="mt-3 sm:mt-4 rounded-2xl border border-line bg-white p-5 md:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-line pb-4">
            <div>
              <h2 className="text-base font-bold text-ink">Estimativa de comissões da equipe</h2>
              <p className="text-xs text-muted mt-0.5">Estimativa baseada nas regras atuais de repasse por profissional e serviço.</p>
            </div>
            {metrics.totalCommissionCents > 0 && (
              <div className="flex items-center gap-4 text-xs">
                <span className="text-muted">
                  Total comissões: <strong className="text-ink">{formatBRL(metrics.totalCommissionCents)}</strong>
                </span>
                <span className="text-muted">
                  Líquido da casa: <strong className="text-brand-ink">{formatBRL(metrics.netHouseTotalCents || 0)}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line/70 text-muted uppercase tracking-wider text-[10px]">
                  <th className="pb-3 font-semibold">Profissional</th>
                  <th className="pb-3 font-semibold">Regra de comissão</th>
                  <th className="pb-3 font-semibold text-center">Atendimentos concluídos</th>
                  <th className="pb-3 font-semibold text-right">Valor dos atendimentos</th>
                  <th className="pb-3 font-semibold text-right">Comissão estimada</th>
                  <th className="pb-3 font-semibold text-right">Valor para o estabelecimento após comissão</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {data.professionalCommissions.map((p: any) => (
                  <tr key={p.id} className="hover:bg-canvas/50 transition">
                    <td className="py-3 font-bold text-ink flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-brand-soft text-brand-ink grid place-items-center text-[10px] font-extrabold uppercase shrink-0">
                        {p.name.slice(0, 2)}
                      </div>
                      <span className="truncate">{p.name}</span>
                    </td>
                    <td className="py-3 text-muted">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-100 text-ink font-semibold text-[11px]">
                        {p.commissionLabel || `${p.commissionRate}% (padrão)`}
                      </span>
                    </td>
                    <td className="py-3 text-center text-muted font-medium">
                      {p.completedCount}
                    </td>
                    <td className="py-3 text-right font-semibold text-ink">
                      {formatBRL(p.grossRevenueCents)}
                    </td>
                    <td className="py-3 text-right font-bold text-amber-700">
                      {formatBRL(p.commissionCents)}
                    </td>
                    <td className="py-3 text-right font-bold text-brand-ink">
                      {formatBRL(p.netHouseCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </div>
      </details>

      <div className="mt-3 sm:mt-4 grid gap-3 sm:gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="rounded-2xl border border-line bg-white">
          <div className="flex items-center justify-between border-b border-line px-5 py-4 md:px-6">
            <div>
              <div className="font-semibold text-ink">Atendimentos por serviço</div>
              <div className="mt-1 text-xs text-muted">Concluídos, confirmados e faltas no período e faixa de valor</div>
            </div>
          </div>
          <div>
            {(topServices || []).length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-muted">
                Ainda não há agendamentos concluídos ou confirmados.
              </div>
            ) : (
              (topServices as any[]).slice(0, 6).map((s, i) => (
                <div
                  key={s.name}
                  className={`grid grid-cols-[2rem_1fr_auto] items-center gap-3 px-5 py-4 md:px-6 ${
                    i !== Math.min((topServices || []).length, 6) - 1
                      ? "border-b border-line/70"
                      : ""
                  }`}
                >
                  <div className="text-sm font-bold text-disabled">{i + 1}</div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-ink">{s.name}</div>
                    <div className="text-xs text-muted">{s.count} agendamentos</div>
                  </div>
                  <div className="text-sm font-bold text-ink">
                    {formatBRL(s.revenueCents || 0)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-white p-4 sm:p-5">
          <div className="font-semibold text-ink">Resumo do plano</div>
          <div className="mt-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted">Plano</span>
              <span className="text-sm font-bold text-ink">{metrics.plan || "—"}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted">Situação da conta</span>
              {(() => {
                const badge = getStatusBadge(metrics.subscriptionStatus, metrics.accessState, metrics.daysRemaining);
                return (
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badge.style}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
                    {badge.label}
                  </span>
                );
              })()}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted">WhatsApp no ciclo</span>
                <span className="text-sm font-bold text-ink">
                  {metrics.waSentCount ?? 0} / {metrics.waQuota ?? "—"}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-brand transition-all"
                  style={{
                    width: `${Math.min(100, Math.round(((metrics.waSentCount ?? 0) / Math.max(1, metrics.waQuota || 1)) * 100))}%`,
                  }}
                />
              </div>
              {metrics.waCycleEndsAt && (
                <div className="text-[11px] text-muted">
                  Ciclo até {new Date(metrics.waCycleEndsAt).toLocaleDateString("pt-BR")}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted">Agendamentos na semana</span>
              <span className="text-sm font-bold text-ink">
                {metrics.weeklyTotal ?? "—"}
              </span>
            </div>
            {typeof metrics.totalCustomers === "number" && (
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted">Clientes cadastrados</span>
                <span className="text-sm font-bold text-ink">{metrics.totalCustomers}</span>
              </div>
            )}
          </div>
          <div className="mt-5 rounded-xl bg-success-soft p-3 text-xs leading-relaxed text-success-dark">
            <span className="font-bold">Dica:</span> compartilhe o link da sua página pública
            para receber agendamentos sem precisar atender o WhatsApp.
          </div>
        </div>
      </div>
    </div>
  );
}
