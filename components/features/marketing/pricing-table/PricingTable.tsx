"use client";

import { CalendarDays, Check, MessageCircle, Palette, Users } from "lucide-react";
import Link from "next/link";
import { PLAN_LIMITS, PLAN_ORDER, annualPriceCents, annualSavingsCents, type TenantPlan } from "@/lib/types";
import { useState } from "react";

const formatNumber = (value: number) => value.toLocaleString("pt-BR");

function featuresFor(plan: TenantPlan) {
  return PLAN_LIMITS[plan].features.map((label) => {
    const icon = label.toLowerCase().includes("whatsapp") ? MessageCircle
      : label.toLowerCase().includes("profissional") ? Users
        : label.toLowerCase().includes("logo") || label.toLowerCase().includes("personaliz") ? Palette
          : label.toLowerCase().includes("agendamento") || label.toLowerCase().includes("divulgação") ? CalendarDays
            : Check;
    return { icon, label };
  });
}

export function PricingTable() {
  const [cycle, setCycle] = useState<"monthly" | "annual">("annual");
  return (
    <section id="planos" aria-labelledby="pricing-heading" className="landing-section bg-white py-16 sm:py-24 lg:py-28">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-8 lg:px-10">
        <div className="grid gap-5 md:grid-cols-[.8fr_1.2fr] md:items-end md:gap-10">
          <div><h2 id="pricing-heading" className="landing-heading">Escolha seu plano. Economize o ano inteiro.</h2></div>
          <p className="landing-lead max-w-[62ch] md:pb-1">No anual, você paga uma vez por ano e economiza pelo menos 15% em relação ao mensal.</p>
        </div>
        <div role="group" aria-label="Período de cobrança" className="mt-6 inline-flex rounded-full border border-line bg-slate-50 p-1">
          <button type="button" aria-pressed={cycle === "monthly"} onClick={() => setCycle("monthly")} className={`rounded-full px-4 py-2 text-sm font-bold ${cycle === "monthly" ? "bg-white text-brand-ink shadow" : "text-muted"}`}>Mensal</button>
          <button type="button" aria-pressed={cycle === "annual"} onClick={() => setCycle("annual")} className={`rounded-full px-4 py-2 text-sm font-bold ${cycle === "annual" ? "bg-white text-brand-ink shadow" : "text-muted"}`}>Anual — economize pelo menos 15%</button>
        </div>

        <div className="mt-8 grid items-stretch gap-3 sm:grid-cols-2 xl:grid-cols-3 xl:gap-4">
          {PLAN_ORDER.map((id) => {
            const plan = PLAN_LIMITS[id];
            const planFeatures = featuresFor(id);
            const popular = id === "profissional";
            return <article key={id} className={`relative flex min-w-0 flex-col overflow-hidden rounded-[1.5rem] border bg-white p-4 sm:rounded-[1.75rem] sm:p-5 ${popular ? "border-brand-dark shadow-[0_25px_70px_-45px_rgba(8,127,102,.55)] ring-1 ring-brand-dark/10" : "border-line shadow-[0_18px_50px_-42px_rgba(24,26,32,.22)]"}`}>
              {popular && <div className="absolute inset-x-0 top-0 h-1 bg-brand" />}
              <div className="flex min-h-8 items-start justify-between gap-2"><h3 className="text-base font-extrabold text-ink">{plan.name}</h3></div>
              <p className="mt-2 min-h-10 text-xs leading-5 text-muted">{plan.description}</p>
              {cycle === "annual" ? <div className="mt-3"><p className="text-2xl font-extrabold text-muted line-through sm:text-4xl">12 mensalidades: R$ {formatNumber(plan.priceMonthly * 12)}</p><p className="mt-1 text-xl font-extrabold text-ink sm:text-3xl">R$ {formatNumber(annualPriceCents(id) / 100)} / ano</p><p className="mt-1 text-sm font-semibold text-brand-ink">Você economiza R$ {formatNumber(annualSavingsCents(id) / 100)} por ano.</p><p className="mt-1 text-sm text-muted">Pagamento único anual · renovação anual.</p></div> : <div className="mt-3 flex flex-wrap items-baseline gap-1"><span className="text-3xl font-extrabold tracking-[-.045em] text-ink sm:text-4xl">R$ {formatNumber(plan.priceMonthly)}</span><span className="text-sm font-semibold text-muted">/ mês</span><p className="w-full text-sm text-muted">Cobrança mensal.</p></div>}
              <Link href={`/cadastro?plano=${id}&ciclo=${cycle}`} className={`mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full px-3 text-center text-xs font-extrabold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-dark ${popular ? "bg-brand-dark text-white hover:-translate-y-0.5 hover:shadow-brand" : "border border-brand/25 bg-brand-soft text-brand-ink hover:border-brand-dark hover:bg-brand-soft/70"}`}>
                Testar por 14 dias
              </Link>
              <p className="mt-2 text-center text-sm text-muted">Sem cartão no teste</p>
              <div className="mt-5 border-t border-line pt-4">
                <ul className="space-y-2">
                  {planFeatures.map(({ icon: Icon, label }) => <li key={label} className="flex min-w-0 items-start gap-2 text-[10px] leading-[1.6] text-ink sm:text-[11px]"><Icon aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-ink" /><span className="min-w-0">{label}</span></li>)}
                </ul>
              </div>
            </article>;
          })}
        </div>
        <p className="mx-auto mt-5 max-w-[900px] text-center text-[10px] leading-5 text-muted sm:text-xs sm:leading-6">
          No teste de 14 dias, a cota é de até 100 mensagens de WhatsApp. Após contratar, as cotas mensais são de até {PLAN_LIMITS.essencial.monthlyWhatsAppQuota.toLocaleString("pt-BR")} no Essencial, {PLAN_LIMITS.profissional.monthlyWhatsAppQuota.toLocaleString("pt-BR")} no Profissional e {PLAN_LIMITS.equipe.monthlyWhatsAppQuota.toLocaleString("pt-BR")} no Equipe. O envio depende da configuração da integração. O Essencial não exporta o histórico de clientes e serviços.
        </p>
      </div>
    </section>
  );
}
