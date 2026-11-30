import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Clock3,
  ExternalLink,
  Plus,
  Store,
  UsersRound,
} from "lucide-react";
import { serverAccount } from "@/lib/panel-server";
import { listEstablishments } from "@/lib/account-auth";
import { getAccessState } from "@/lib/billing-access";
import { AccountShell } from "@/components/layout/account-shell";
import { RemoveEstablishmentButton } from "@/components/features/panel/establishments/remove-establishment";

export const dynamic = "force-dynamic";

const PLAN_LABELS: Record<string, string> = {
  essencial: "Essencial",
  profissional: "Profissional",
  equipe: "Equipe",
};

function formatDate(value: string | null | undefined, timeZone: string) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone,
  }).format(date);
}

function statusDetails(access: ReturnType<typeof getAccessState>) {
  if (access.isTrial) {
    return {
      label: "Em período de teste",
      hint:
        access.daysRemaining === 0
          ? "O teste termina hoje. Confira o plano para manter o acesso."
          : `Restam ${access.daysRemaining ?? "—"} dia(s) de teste. Aproveite para concluir a configuração.`,
      dateLabel: "Fim do teste",
      date: access.trialEndsAt,
      tone: "emerald",
      action: "Configurar estabelecimento",
      actionHref: "panel",
    };
  }
  if (access.isPastDue) {
    return {
      label: "Pagamento em atraso",
      hint: "O acesso segue no período de tolerância. Regularize para evitar interrupção.",
      dateLabel: "Regularizar até",
      date: access.graceEndsAt,
      tone: "amber",
      action: "Regularizar pagamento",
      actionHref: "billing",
    };
  }
  if (access.allowed) {
    return {
      label: "Assinatura ativa",
      hint: "Estabelecimento disponível para receber e gerenciar agendamentos.",
      dateLabel: "Acesso pago até",
      date: access.paidUntil,
      tone: "emerald",
      action: "Abrir painel",
      actionHref: "panel",
    };
  }
  return {
    label: access.state === "suspended" ? "Acesso suspenso" : "Plano inativo",
    hint: access.reason || "Revise o plano para reativar o estabelecimento.",
    dateLabel: access.trialEndsAt ? "Teste encerrado em" : "Situação",
    date: access.trialEndsAt,
    tone: "red",
    action: "Ver opções de pagamento",
    actionHref: "billing",
  };
}

export default async function Hub() {
  const account = await serverAccount();
  const units = await listEstablishments(account.user_id);
  const limit = account.establishment_limit + account.additional_establishment_slots;
  const ownedCount = units.filter((unit) => unit.role === "owner").length;
  const availableSlots = Math.max(0, limit - ownedCount);
  const attentionCount = units.filter((unit) => {
    const state = getAccessState(unit, new Date(), unit.timezone);
    return !state.allowed || state.isPastDue;
  }).length;

  return (
    <AccountShell>
      <div className="relative isolate overflow-hidden rounded-3xl border border-line bg-white p-6 shadow-sm sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 -z-10 h-56 w-56 rounded-full bg-brand/10 blur-3xl" />
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Meus estabelecimentos</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">Veja rapidamente como está cada negócio e qual é o próximo passo para manter sua operação em dia.</p>
          </div>
          {account.account_id && !account.is_demo && availableSlots > 0 && (
            <Link href="/painel/estabelecimentos/novo" className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 font-bold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-brand-dark hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transform-none">
              <Plus className="h-5 w-5 transition-transform duration-200 group-hover:rotate-90 motion-reduce:transform-none" />
              Adicionar estabelecimento
            </Link>
          )}
        </div>

        <div className="mt-7 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-line bg-canvas/70 p-4 transition duration-200 hover:-translate-y-0.5 hover:border-brand/30 hover:shadow-sm motion-reduce:transform-none">
            <p className="text-xs font-semibold text-muted">Estabelecimentos vinculados</p>
            <p className="mt-1 text-2xl font-bold text-ink">{units.length}</p>
          </div>
          <div className="rounded-2xl border border-line bg-canvas/70 p-4 transition duration-200 hover:-translate-y-0.5 hover:border-brand/30 hover:shadow-sm motion-reduce:transform-none">
            <p className="text-xs font-semibold text-muted">Unidades próprias disponíveis</p>
            <p className="mt-1 text-2xl font-bold text-ink">{account.account_id ? `${ownedCount} / ${limit}` : "Acesso de membro"}</p>
          </div>
          <div className={`rounded-2xl border p-4 transition duration-200 hover:-translate-y-0.5 hover:shadow-sm motion-reduce:transform-none ${attentionCount ? "border-amber-200 bg-amber-50/70" : "border-emerald-200 bg-emerald-50/60"}`}>
            <p className="text-xs font-semibold text-muted">Precisam de atenção</p>
            <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-ink">{attentionCount}<span className="text-sm font-medium text-muted">{attentionCount === 1 ? "unidade" : "unidades"}</span></p>
          </div>
        </div>
      </div>

      {units.length === 0 ? (
        <section className="my-8 rounded-3xl border border-dashed border-line bg-white px-6 py-12 text-center shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand-ink"><Store className="h-7 w-7" /></div>
          <h2 className="mt-5 text-xl font-bold text-ink">Sua operação começa aqui</h2>
          <p className="mx-auto my-3 max-w-lg text-sm leading-6 text-muted">Cadastre seu estabelecimento para configurar serviços, horários e profissionais e começar a receber agendamentos.</p>
          {account.account_id && !account.is_demo && limit > 0 && <Link href="/painel/estabelecimentos/novo" className="group mt-2 inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-3 font-bold text-white transition duration-200 hover:-translate-y-0.5 hover:bg-brand-dark hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transform-none">Criar estabelecimento <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1 motion-reduce:transform-none" /></Link>}
        </section>
      ) : (
        <section className="my-8" aria-labelledby="business-list-title">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div><h2 id="business-list-title" className="text-xl font-bold text-ink">Resumo dos negócios</h2><p className="mt-1 text-sm text-muted">Situação, acesso e tarefa recomendada para cada unidade.</p></div>
            {attentionCount > 0 && <p className="hidden items-center gap-1.5 text-xs font-semibold text-amber-800 sm:flex"><CircleAlert className="h-4 w-4" /> {attentionCount} requer{attentionCount === 1 ? "" : "em"} atenção</p>}
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            {units.map((unit) => {
              const access = getAccessState(unit, new Date(), unit.timezone);
              const details = statusDetails(access);
              const palette = details.tone === "amber"
                ? { panel: "border-amber-200 bg-amber-50/70", text: "text-amber-900", dot: "bg-amber-500", icon: <Clock3 className="h-4 w-4" /> }
                : details.tone === "red"
                  ? { panel: "border-red-200 bg-red-50/70", text: "text-red-900", dot: "bg-red-500", icon: <CircleAlert className="h-4 w-4" /> }
                  : { panel: "border-emerald-200 bg-emerald-50/70", text: "text-emerald-900", dot: "bg-emerald-500", icon: <CheckCircle2 className="h-4 w-4" /> };
              const actionHref = details.actionHref === "billing"
                ? `/painel/${unit.slug}/plano`
                : `/painel/${unit.slug}/${unit.role === "owner" ? "metricas" : "agenda"}`;
              const date = formatDate(details.date, unit.timezone);

              return (
                <article key={unit.id} className="group relative overflow-hidden rounded-3xl border border-line bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:border-brand/30 hover:shadow-xl focus-within:border-brand/40 focus-within:shadow-lg motion-reduce:transform-none">
                  <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand via-emerald-400 to-lime-300 opacity-70 transition-opacity duration-300 group-hover:opacity-100" />
                  <div className="p-5 sm:p-6">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-ink transition duration-300 group-hover:rotate-3 group-hover:scale-105 motion-reduce:transform-none"><Store className="h-6 w-6" /></div>
                        <div className="min-w-0 pt-0.5"><h3 className="truncate text-lg font-bold text-ink sm:text-xl">{unit.name}</h3><p className="mt-1 truncate text-sm text-muted">folhaagenda.com.br/{unit.slug}</p></div>
                      </div>
                      <span className="shrink-0 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] font-bold capitalize text-muted">{unit.role === "owner" ? "Responsável" : "Membro"}</span>
                    </div>

                    <div className={`mt-5 rounded-2xl border p-4 ${palette.panel}`}>
                      <div className={`flex items-center gap-2 text-sm font-bold ${palette.text}`}><span className={`h-2 w-2 rounded-full ${palette.dot} ${access.allowed && !access.isPastDue ? "animate-pulse motion-reduce:animate-none" : ""}`} />{details.label}</div>
                      <p className="mt-2 text-sm leading-5 text-muted">{details.hint}</p>
                      {date && <p className={`mt-3 flex items-center gap-2 text-xs font-semibold ${palette.text}`}>{palette.icon}<span>{details.dateLabel}: {date}</span></p>}
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-canvas/80 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Plano</p><p className="mt-1 font-bold capitalize text-ink">{PLAN_LABELS[unit.plan] || unit.plan}</p></div>
                      <div className="rounded-xl bg-canvas/80 p-3"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Agenda pública</p><p className="mt-1 flex items-center gap-1.5 font-bold text-ink"><CalendarDays className="h-4 w-4 text-brand-ink" />{access.canBook ? "Disponível" : "Pausada"}</p></div>
                    </div>

                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                      <Link href={actionHref} className="group/action inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-bold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-brand-dark hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transform-none">
                        {details.action}<ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover/action:translate-x-1 motion-reduce:transform-none" />
                      </Link>
                      {unit.role === "owner" && <Link href={`/painel/${unit.slug}/profissionais`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-3 text-sm font-semibold text-ink transition duration-200 hover:-translate-y-0.5 hover:border-brand/40 hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand motion-reduce:transform-none"><UsersRound className="h-4 w-4" /> Equipe</Link>}
                      {unit.role === "owner" && account.account_id && !account.is_demo && <RemoveEstablishmentButton tenantId={unit.id} name={unit.name} />}
                    </div>
                    <Link href={`/${unit.slug}`} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted underline decoration-transparent underline-offset-4 transition-colors hover:text-brand-ink hover:decoration-current focus-visible:rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">Abrir agenda pública <ExternalLink className="h-3.5 w-3.5" /></Link>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {ownedCount >= limit && limit > 0 && <p className="mt-6 rounded-xl border border-line bg-white p-4 text-sm text-muted">Você atingiu o limite de {limit} estabelecimento(s) próprio(s) da conta.</p>}
    </AccountShell>
  );
}
