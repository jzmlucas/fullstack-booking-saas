"use client";

import { useState, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Layers,
  Settings,
  TrendingUp,
  UsersRound,
} from "lucide-react";
import { Header } from "@/components/layout/site-header";
import { Footer } from "@/components/layout/site-footer";
import { useScrollReveal } from "./useScrollReveal";

const fmt = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

const benefits = [
  {
    title: "Acompanhe o que entrou",
    body: "Consulte assinaturas e pagamentos para distinguir valores contratados de cobranças confirmadas.",
    icon: TrendingUp,
  },
  {
    title: "Crie uma oferta de retorno",
    body: "Organize créditos, descontos ou serviços incluídos para apresentar uma opção recorrente aos clientes frequentes.",
    icon: UsersRound,
  },
  {
    title: "Considere sua margem",
    body: "Defina benefícios e limites de uso com os custos por atendimento e a capacidade da agenda em mente.",
    icon: Settings,
  },
  {
    title: "Acompanhe o uso",
    body: "Consulte assinantes, créditos e utilização dos benefícios no fluxo de gestão do clube.",
    icon: Layers,
  },
  {
    title: "Planeje a capacidade",
    body: "Estime quantas utilizações o plano pode gerar e compare essa demanda com os horários disponíveis.",
    icon: CreditCard,
  },
  {
    title: "Teste antes de publicar",
    body: "Simule assinantes, mensalidade, custos e taxas para entender o que suas próprias premissas indicam.",
    icon: BarChart3,
  },
] as const;

const steps = [
  {
    number: "01",
    title: "Defina uma oferta que fecha a conta",
    body: "Escolha preço, benefícios e limites de uso. Considere custo por serviço, frequência e capacidade antes de publicar.",
    img: "/illustrations/clubes-negocios/operacao-clean.png",
    alt: "Profissional organizando planos e tarefas do negócio",
  },
  {
    number: "02",
    title: "Apresente o valor com clareza",
    body: "Explique o que está incluído, quanto custa e quais são as regras. Com a cobrança configurada, o cliente pode contratar pelo portal.",
    img: "/illustrations/clubes-negocios/equipe-clean.png",
    alt: "Equipe de profissionais preparada para atender clientes",
  },
  {
    number: "03",
    title: "Acompanhe adesão e utilização",
    body: "Consulte assinaturas, pagamentos e créditos usados. Ajuste preço e benefícios conforme os dados da sua operação.",
    img: "/illustrations/clubes-negocios/gestao-clean.png",
    alt: "Empreendedor acompanhando resultados do clube",
  },
] as const;

const faqs = [
  [
    "Preciso oferecer serviços ilimitados?",
    "Não. Você pode começar com um plano de quantidade definida de serviços ou créditos. Planos ilimitados exigem regras claras e análise cuidadosa de capacidade e custo.",
  ],
  [
    "Assinatura garante faturamento?",
    "Não. Receita contratada não é receita recebida. Cancelamentos, inadimplência, taxas, impostos e custos operacionais afetam o resultado.",
  ],
  [
    "Como definir o preço do plano?",
    "Calcule custo variável por utilização, frequência provável, capacidade da agenda, taxas e margem desejada. Teste cenários no simulador antes de divulgar.",
  ],
  [
    "Posso continuar atendendo clientes avulsos?",
    "Sim. Uma estratégia híbrida permite manter serviços avulsos e oferecer clubes a clientes interessados em recorrência.",
  ],
  [
    "E se o cliente não usar todos os benefícios?",
    "Defina previamente a política de validade, acúmulo ou expiração de créditos, com comunicação transparente e respeito às normas de defesa do consumidor.",
  ],
  [
    "Como funcionam cancelamentos e cobranças?",
    "As regras de cancelamento, reembolso e cobrança devem ser apresentadas claramente ao assinante. Confirme no seu painel os meios de pagamento e automações efetivamente habilitados.",
  ],
] as const;

export default function ClubesLanding() {
  const [members, setMembers] = useState<number | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [cost, setCost] = useState<number | null>(null);
  const [fees, setFees] = useState<number | null>(null);
  const [loss, setLoss] = useState<number | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  useScrollReveal(containerRef, progressBarRef, {
    revealClass: "reveal",
    isVisibleClass: "is-visible",
  });

  const hasScenario = members !== null && price !== null && cost !== null && fees !== null && loss !== null;
  const active = (members ?? 0) * (1 - (loss ?? 0) / 100);
  const gross = active * (price ?? 0);
  const net = gross * (1 - (fees ?? 0) / 100) - active * (cost ?? 0);

  return (
    <div ref={containerRef} className="marketing-site min-h-screen bg-white text-ink antialiased selection:bg-brand-soft selection:text-brand-ink">
      {/* Top Reading Progress Bar */}
      <div
        ref={progressBarRef}
        className="fixed top-0 left-0 right-0 h-1 bg-brand z-[1001] origin-left scale-x-0 pointer-events-none transition-transform duration-75"
        aria-hidden="true"
      />

      <svg aria-hidden="true" className="pointer-events-none absolute h-0 w-0" focusable="false">
        <filter id="club-image-alpha-clean">
          <feComponentTransfer>
            <feFuncA type="linear" slope="1.5" intercept="-.18" />
          </feComponentTransfer>
        </filter>
      </svg>

      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[200] focus:rounded-xl focus:bg-white focus:p-4 focus:font-bold focus:text-brand-ink focus:shadow-xl"
      >
        Pular para o conteúdo
      </a>

      <Header />

      <main id="conteudo-principal" className="pt-[72px] lg:pt-[82px]">
        {/* ================= HERO SECTION ================= */}
        <section className="relative overflow-hidden bg-white pt-12 pb-16 lg:pt-20 lg:pb-24">
          <div aria-hidden="true" className="absolute inset-0 bg-grid-pattern opacity-40 pointer-events-none" />
          <div aria-hidden="true" className="absolute -top-24 right-0 h-96 w-96 rounded-full bg-brand-soft/80 blur-3xl pointer-events-none" />

          <div className="relative mx-auto max-w-[1380px] px-5 sm:px-8 lg:px-10 xl:px-14">
            <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
              {/* Left Column */}
              <div data-reveal className="max-w-[650px]">
                <h1 className="text-[2.75rem] font-extrabold leading-[1.02] tracking-[-0.055em] text-ink sm:text-[4rem] lg:text-[4.5rem]">
                  Crie uma oferta de assinatura que respeite sua margem.
                </h1>

                <p className="mt-6 text-base leading-relaxed text-muted sm:text-lg sm:leading-8">
                  Monte planos com preço, benefícios e limites de uso. Acompanhe assinantes e utilização, simule custos e avalie se a receita recorrente faz sentido para sua operação.
                </p>

                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Link
                    href="/cadastro?plano=profissional"
                    className="group relative inline-flex h-14 items-center justify-center gap-2 overflow-hidden rounded-2xl bg-brand px-8 text-[15px] font-extrabold text-white shadow-[0_18px_40px_-16px_rgba(13,184,141,.65)] transition-all duration-300 hover:-translate-y-1 hover:bg-brand-dark hover:shadow-[0_24px_50px_-12px_rgba(13,184,141,.8)]"
                  >
                    Testar Profissional por 14 dias
                    <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
                  </Link>

                  <a
                    href="#como-funciona"
                    className="inline-flex h-14 items-center justify-center gap-3 rounded-2xl border border-black/10 bg-white/95 px-7 text-[15px] font-bold text-ink shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-brand/30 hover:bg-brand-soft/40 hover:shadow-md"
                  >
                    <ArrowDown className="h-4 w-4 text-brand" />
                    Entender como funciona
                  </a>
                </div>

                <div className="mt-8 flex items-center gap-3 border-t border-black/5 pt-5 text-xs font-semibold text-muted">
                  <span className="grid h-5 w-5 place-items-center rounded-full bg-brand text-white text-[10px]">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  Clubes disponíveis em todos os planos · o Essencial permite 1 clube · teste por 14 dias, sem cartão.
                </div>
              </div>

              {/* Right Column / Hero Illustration & Floater */}
              <div data-reveal data-delay="100" className="relative flex justify-center">
                <div className="relative w-full max-w-[520px]">
                  <div className="absolute inset-0 rounded-full bg-radial from-brand-soft/80 via-brand-soft/30 to-transparent blur-2xl -z-10" />
                  <Image
                    src="/illustrations/clubes-negocios/gestao-clean.png"
                    alt="Empreendedor acompanhando indicadores e crescimento do negócio"
                    width={860}
                    height={1024}
                    priority
                    className="h-auto w-full object-contain filter drop-shadow-xl"
                  />

                  {/* Floating Metric Card */}
                  <div className="absolute -bottom-4 right-2 sm:right-6 rounded-2xl border border-black/[0.08] bg-white/95 p-4 sm:p-5 shadow-[0_20px_50px_-15px_rgba(15,23,42,0.18)] backdrop-blur-md max-w-[280px]">
                    <p className="text-[11px] font-semibold text-muted">Antes de lançar um clube</p>
                    <p className="mt-1 text-sm font-extrabold text-ink">Compare receita, custos e uso.</p>
                    <p className="mt-1 text-xs leading-5 text-muted">Use suas próprias premissas no simulador e avalie o impacto na operação.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================= TRUST STRIP ================= */}
        <section className="relative z-30 border-y border-black/[0.06] bg-white/80 backdrop-blur-md py-6">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-10">
            <div className="flex flex-col md:flex-row items-center justify-between gap-6 text-center md:text-left">
              <div className="flex items-center gap-3">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-ink font-bold">
                  <CreditCard className="h-6 w-6 text-brand" />
                </span>
                <div>
                  <p className="text-base font-extrabold text-ink">Uma nova opção de compra para seus clientes.</p>
                  <p className="text-sm text-muted">Mantenha serviços avulsos e apresente planos recorrentes com benefícios e regras definidos por você.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================= BENEFITS SECTION ================= */}
        <section id="beneficios" className="bg-[#E8F8F3] py-16 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-10">
            <div data-reveal className="max-w-3xl">
              <h2 className="text-3xl font-extrabold tracking-[-0.05em] text-ink sm:text-5xl">
                Um clube bom para o cliente. <span className="text-brand">Saudável para o negócio.</span>
              </h2>

              <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
                Um clube só faz sentido quando o valor é claro para o cliente e os custos cabem na sua operação. O FolhaAgenda ajuda a organizar a oferta e acompanhar seu uso.
              </p>
            </div>

            <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {benefits.map((benefit, i) => {
                const Icon = benefit.icon;
                return (
                  <article
                    key={benefit.title}
                    data-reveal
                    data-delay={(i * 80).toString()}
                    className="group relative rounded-[2rem] border border-black/[0.06] bg-white p-7 shadow-[0_15px_45px_-35px_rgba(15,23,42,.18)] transition-all duration-300 hover:-translate-y-1 hover:border-brand/30 hover:shadow-[0_25px_60px_-25px_rgba(13,184,141,.25)]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand-ink transition-all duration-300 group-hover:bg-brand group-hover:text-white group-hover:scale-110">
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="text-xs font-black text-brand tracking-tighter">0{i + 1}</span>
                    </div>

                    <h3 className="mt-6 text-xl font-extrabold text-ink tracking-tight">{benefit.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-muted">{benefit.body}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* ================= HOW IT WORKS ================= */}
        <section id="como-funciona" className="bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-10">
            <div data-reveal className="text-center">
              <h2 className="mx-auto max-w-3xl text-3xl font-extrabold tracking-[-0.055em] text-ink sm:text-5xl">
                Da oferta à assinatura: <span className="text-brand">acompanhe cada etapa.</span>
              </h2>
            </div>

            <div className="mt-12 grid gap-8 lg:grid-cols-3">
              {steps.map((step, i) => (
                <article
                  key={step.number}
                  data-reveal
                  data-delay={(i * 100).toString()}
                  className="relative rounded-[2.25rem] border border-black/[0.06] bg-[#E8F8F3] p-7 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-brand/30 hover:shadow-md"
                >
                  <div className="relative overflow-hidden rounded-2xl bg-gradient-to-b from-white to-brand-soft/50 p-4 h-52 flex items-center justify-center">
                    <Image
                      src={step.img}
                      alt={step.alt}
                      width={720}
                      height={500}
                      loading="lazy"
                      className="max-h-44 w-auto object-contain"
                    />
                  </div>

                  <span className="mt-6 inline-block text-xs font-extrabold tracking-widest text-brand-ink uppercase">
                    PASSO {step.number}
                  </span>

                  <h3 className="mt-2 text-2xl font-extrabold text-ink">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted">{step.body}</p>

                  {i < steps.length - 1 && (
                    <span aria-hidden="true" className="absolute -right-5 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-black/[0.06] bg-white text-brand shadow-sm lg:grid">
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ================= UNIT ECONOMICS ================= */}
        <section className="bg-[#E8F8F3] py-16 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-10">
            <div data-reveal className="mx-auto max-w-3xl text-center">
              <h2 className="text-3xl font-extrabold tracking-[-0.05em] text-ink sm:text-5xl">
                Confira se o plano <span className="text-brand">fecha para os dois lados.</span>
              </h2>
              <p className="mt-4 text-base leading-relaxed text-muted sm:text-lg">
                Uma mensalidade precisa fazer sentido para quem assina e para quem entrega o serviço. Comece pelas variáveis que afetam sua margem e sua capacidade.
              </p>
            </div>

            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {[
                { title: "Custo por utilização", body: "Quanto custa entregar cada serviço ou benefício incluído no plano?" },
                { title: "Frequência e capacidade", body: "Quantas vezes o assinante pode usar o plano e em quais horários sua equipe consegue atender?" },
                { title: "Receita efetivamente recebida", body: "Considere taxas, inadimplência e cancelamentos; valor contratado não é o mesmo que valor recebido." },
              ].map((item, index) => (
                <article key={item.title} data-reveal data-delay={(index * 80).toString()} className="rounded-[2rem] border border-black/[0.06] bg-white p-7 shadow-sm">
                  <span className="text-xs font-black tracking-widest text-brand">0{index + 1}</span>
                  <h3 className="mt-4 text-xl font-extrabold text-ink">{item.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted">{item.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ================= INTERACTIVE SIMULATOR ================= */}
        <section id="simulador" className="bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-10">
            <div data-reveal className="text-center">
              <h2 className="mx-auto max-w-3xl text-3xl font-extrabold tracking-[-0.055em] text-ink sm:text-5xl">
                Faça uma projeção com <span className="text-brand">as premissas do seu negócio.</span>
              </h2>

              <p className="mx-auto mt-4 max-w-2xl text-base text-muted sm:text-lg">
                Informe assinantes, mensalidade, custo por assinante, taxas e não recebimento estimado. O simulador calcula uma referência; não prevê adesão nem substitui seu controle financeiro.
              </p>
            </div>

            <div className="mt-12 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
              {/* Controls */}
              <div data-reveal data-delay="0" className="rounded-[2.5rem] border border-black/[0.06] bg-[#E8F8F3] p-6 sm:p-8 shadow-sm">
                <div className="flex items-center justify-between">
                  <label htmlFor="club-members" className="text-base font-extrabold text-ink">Assinantes no cenário</label>
                </div>
                <input
                  id="club-members"
                  type="number"
                  min="0"
                  step="1"
                  value={members ?? ""}
                  onChange={(e) => setMembers(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
                  placeholder="Informe a quantidade"
                  className="mt-3 block w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm font-bold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                />

                <div className="mt-6 grid gap-5 sm:grid-cols-2">
                  <div>
                    <label htmlFor="club-price" className="block text-xs font-bold text-ink">Mensalidade por assinante (R$)</label>
                    <input
                      id="club-price"
                      type="number"
                      min="0"
                      step="0.1"
                      value={price ?? ""}
                      onChange={(e) => setPrice(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
                      placeholder="Informe a mensalidade"
                      className="mt-2 block w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm font-bold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                  </div>

                  <div>
                    <label htmlFor="club-cost" className="block text-xs font-bold text-ink">Custo mensal por assinante (R$)</label>
                    <input
                      id="club-cost"
                      type="number"
                      min="0"
                      step="1"
                      value={cost ?? ""}
                      onChange={(e) => setCost(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
                      placeholder="Informe o custo"
                      className="mt-2 block w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm font-bold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                  </div>

                  <div>
                    <label htmlFor="club-fees" className="block text-xs font-bold text-ink">Taxas sobre a receita (%)</label>
                    <input
                      id="club-fees"
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={fees ?? ""}
                      onChange={(e) => setFees(e.target.value === "" ? null : Math.min(100, Math.max(0, Number(e.target.value))))}
                      placeholder="Informe a taxa"
                      className="mt-2 block w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm font-bold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                  </div>

                  <div>
                    <label htmlFor="club-loss" className="block text-xs font-bold text-ink">Percentual estimado que não será recebido (%)</label>
                    <input
                      id="club-loss"
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={loss ?? ""}
                      onChange={(e) => setLoss(e.target.value === "" ? null : Math.min(100, Math.max(0, Number(e.target.value))))}
                      placeholder="Informe a estimativa"
                      className="mt-2 block w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm font-bold text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                  </div>
                </div>
              </div>

              {/* Results */}
              <div data-reveal data-delay="120" className="rounded-[2.5rem] bg-slate-900 text-white p-6 sm:p-8 border border-white/10 shadow-xl flex flex-col justify-between">
                <div>
                  <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-400">Receita após perdas informadas, antes de taxas e custos</span>
                  {hasScenario ? <p className="mt-2 text-4xl font-black text-brand-mint sm:text-5xl tracking-tight">{fmt(gross)}</p> : <p className="mt-3 text-sm leading-6 text-slate-300">Preencha os campos para ver a estimativa com as suas premissas.</p>}

                  <div className="mt-8 space-y-4 border-t border-white/10 pt-6">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-300">Projeção anual, mantendo o cenário</span>
                      <strong className="font-extrabold text-white">{hasScenario ? fmt(gross * 12) : "—"}</strong>
                    </div>

                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-300">Saldo estimado após custos e taxas informados</span>
                      <strong className="font-extrabold text-emerald-400">{hasScenario ? fmt(net) : "—"}</strong>
                    </div>
                  </div>
                </div>

                <p className="mt-8 text-[11px] leading-relaxed text-slate-400 border-t border-white/10 pt-4">
                  Simulação simples, não lucro líquido nem garantia de receita. O cálculo considera os campos informados e não inclui impostos, custos fixos, variação de uso, cancelamentos futuros ou outras despesas.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ================= IN PRACTICE ================= */}
        <section className="bg-[#E8F8F3] py-16 sm:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-10">
            <div className="grid gap-10 lg:grid-cols-2 items-center">
              <div data-reveal className="space-y-6">
                <h2 className="text-3xl font-extrabold tracking-[-0.05em] text-ink sm:text-5xl">
                  Comece pequeno. <span className="text-brand">Aprimore com dados.</span>
                </h2>

                <p className="text-base leading-relaxed text-muted sm:text-lg">
                  Um clube sustentável não depende de oferecer tudo ilimitado. Comece com benefícios simples, limite de utilizações bem definido e uma mensalidade que faça sentido para o seu público.
                </p>

                <ul className="space-y-3 text-sm font-semibold text-ink">
                  <li className="flex items-center gap-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-ink">
                      <CheckCircle2 className="h-4 w-4 text-brand" />
                    </span>
                    Teste a proposta com clientes frequentes.
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-ink">
                      <CheckCircle2 className="h-4 w-4 text-brand" />
                    </span>
                    Calcule custos por serviço e disponibilidade da agenda.
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-ink">
                      <CheckCircle2 className="h-4 w-4 text-brand" />
                    </span>
                    Defina políticas transparentes de uso e cancelamento.
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-ink">
                      <CheckCircle2 className="h-4 w-4 text-brand" />
                    </span>
                    Revise a oferta com base na adesão e utilização.
                  </li>
                </ul>

                <div className="pt-2">
                  <Link
                    href="/cadastro?plano=profissional"
                    className="inline-flex h-13 items-center justify-center gap-2 rounded-2xl bg-brand px-7 text-sm font-extrabold text-white shadow-brand transition hover:-translate-y-0.5 hover:bg-brand-dark"
                  >
                    Testar Profissional por 14 dias <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>

              <div data-reveal data-delay="120" className="relative flex justify-center">
                <div className="relative w-full max-w-[500px] overflow-hidden rounded-[2.5rem] border border-black/[0.06] bg-white p-6 shadow-sm">
                  <Image
                    src="/illustrations/clubes-negocios/equipe-clean.png"
                    alt="Equipe de profissionais reunida para atender clientes"
                    width={860}
                    height={620}
                    loading="lazy"
                    className="h-auto w-full object-contain"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================= FAQ SECTION ================= */}
        <section id="perguntas" className="bg-white py-16 sm:py-20">
          <div className="mx-auto max-w-[920px] px-5 sm:px-8">
            <div data-reveal className="text-center">
              <h2 className="text-3xl font-extrabold tracking-[-0.055em] text-ink sm:text-5xl">
                Antes de lançar, <span className="text-brand">entenda as regras.</span>
              </h2>
            </div>

            <div className="mt-10 space-y-3">
              {faqs.map(([q, a], i) => {
                const isOpen = openFaq === i;
                return (
                  <div
                    key={q}
                    data-reveal
                    data-delay={(i * 60).toString()}
                    className="overflow-hidden rounded-2xl border border-black/[0.07] bg-[#E8F8F3] transition-all duration-200 hover:border-brand/30"
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`faq-answer-${i}`}
                      onClick={() => setOpenFaq(isOpen ? null : i)}
                      className="flex w-full items-center justify-between gap-5 p-6 text-left"
                    >
                      <span className="text-base font-extrabold text-ink sm:text-lg">{q}</span>
                      <span
                        className={`grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-ink transition-transform duration-300 ${
                          isOpen ? "rotate-180 bg-brand text-white" : ""
                        }`}
                      >
                        <ChevronDown className="h-4 w-4" />
                      </span>
                    </button>

                    <div id={`faq-answer-${i}`} hidden={!isOpen}>
                      <p className="px-6 pb-6 text-sm leading-relaxed text-muted sm:text-base">{a}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ================= CALL TO ACTION ================= */}
        <section className="px-5 pb-14 sm:px-8 sm:pb-20 bg-white">
          <div data-reveal className="relative mx-auto max-w-[1280px] overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-brand-soft via-emerald-100/60 to-brand-soft px-6 py-12 shadow-[0_30px_90px_-30px_rgba(13,184,141,0.25)] border border-brand/20 sm:px-12 sm:py-16 lg:px-16">
            <div aria-hidden="true" className="absolute -right-20 -top-20 h-80 w-80 rounded-full border-[40px] border-brand/10 blur-xl pointer-events-none" />
            <div aria-hidden="true" className="absolute -bottom-32 left-1/3 h-80 w-80 rounded-full bg-brand/15 blur-3xl pointer-events-none" />

            <div className="relative grid items-center gap-6 lg:grid-cols-[1fr_auto] lg:gap-10">
              <div>
                <h2 className="max-w-2xl text-3xl font-extrabold tracking-[-0.05em] text-ink sm:text-5xl">
                  Avalie uma nova oferta recorrente para <span className="text-brand">os seus clientes.</span>
                </h2>

                <p className="mt-4 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
                  Use suas premissas para avaliar preço, benefícios e custos. Todos os planos permitem criar clubes, conforme seus limites.
                </p>
              </div>

              <div className="min-w-0">
                <Link
                  href="/cadastro?plano=profissional"
                  className="group flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-brand px-4 py-3 text-center text-sm font-extrabold text-white shadow-[0_20px_45px_-12px_rgba(13,184,141,0.7)] transition-all duration-300 hover:-translate-y-1 hover:bg-brand-dark hover:shadow-[0_25px_55px_-10px_rgba(13,184,141,0.85)] sm:min-h-16 sm:w-auto sm:gap-3 sm:px-8 sm:text-base"
                >
                  Testar Profissional por 14 dias
                  <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
                </Link>

                <div className="mt-4 flex items-center justify-center gap-3 text-xs font-bold text-muted">
                  <span className="grid h-4 w-4 place-items-center rounded-full bg-brand text-white text-[10px]">
                    <Check className="h-2.5 w-2.5" />
                  </span>
                  Sem cartão de crédito
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
