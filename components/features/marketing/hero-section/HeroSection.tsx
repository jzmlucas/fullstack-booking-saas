import Link from "next/link";
import Image from "next/image";
import { ArrowRight, CalendarDays, ChevronDown, Repeat2, UsersRound } from "lucide-react";

export function HeroSection() {
  return (
    <section id="inicio" aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-brand-dark text-white lg:min-h-[100svh]">
      <div aria-hidden="true" className="landing-hero-orbit landing-hero-orbit-one" />
      <div aria-hidden="true" className="landing-hero-orbit landing-hero-orbit-two" />
      <div className="relative mx-auto grid max-w-[1320px] items-center gap-10 px-4 pb-14 pt-32 sm:px-8 sm:pb-20 sm:pt-36 lg:min-h-[100svh] lg:grid-cols-[.88fr_1.12fr] lg:gap-12 lg:px-10 lg:pb-20 lg:pt-36">
        <div className="relative z-10 max-w-[590px]">
          <h1 id="hero-title" className="mt-6 max-w-[13ch] text-[clamp(2.45rem,8vw,5.4rem)] font-bold leading-[1.06] tracking-[-.065em]">
            Menos correria. Mais clientes bem atendidos.
          </h1>
          <p className="mt-5 max-w-[48ch] text-sm leading-7 text-white/80 sm:text-base sm:leading-8">
            Pare de perder tempo organizando horários por mensagem. Receba agendamentos online, organize sua equipe e conte com um chatbot no atendimento.
          </p>
          <div className="mt-7 flex flex-col gap-3 min-[420px]:flex-row min-[420px]:items-center">
            <Link href="/cadastro" className="group inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-extrabold text-brand-ink shadow-[0_12px_30px_-12px_rgba(0,34,27,.45)] transition hover:-translate-y-0.5 hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white min-[420px]:w-auto">
              Testar grátis por 14 dias <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <Link href="#como-funciona" className="inline-flex min-h-11 items-center justify-center gap-2 px-3 text-sm font-bold text-white/85 underline decoration-white/35 underline-offset-4 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              Ver como funciona <ChevronDown className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <p className="mt-4 text-xs leading-5 text-white/65">Teste por 14 dias, sem cartão. Organize sua rotina em um só lugar.</p>

          <div className="mt-8 grid max-w-[500px] grid-cols-3 gap-2 border-t border-white/15 pt-5 sm:gap-4">
            {[{ icon: CalendarDays, label: "Agenda online" }, { icon: UsersRound, label: "Equipe alinhada" }, { icon: Repeat2, label: "Clientes por perto" }].map(({ icon: Icon, label }) => <div key={label} className="flex min-w-0 items-center gap-2 text-[11px] font-bold leading-4 text-white/80 sm:text-xs"><Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" /><span>{label}</span></div>)}
          </div>
        </div>

        <div className="relative z-10 min-w-0 lg:pl-3">
          <Image
            src="/images/folhaagenda-hero-calendar.png"
            alt="Ilustração FolhaAgenda de uma profissional organizando horários em um calendário"
            width={1280}
            height={1280}
            priority
            sizes="(max-width: 1023px) 90vw, 48vw"
            className="mx-auto h-auto w-full max-w-[620px] drop-shadow-[0_28px_50px_rgba(0,34,27,.2)] lg:max-h-[calc(100svh-240px)]"
          />
        </div>
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-[-1px] z-20 leading-none">
        <svg className="block h-10 w-full sm:h-14 lg:h-[72px]" viewBox="0 0 1440 100" preserveAspectRatio="none" focusable="false">
          <path d="M0 48 C180 92 320 100 520 66 C760 24 900 8 1090 40 C1240 66 1340 78 1440 52 V100 H0 Z" fill="#FFFFFF" />
        </svg>
      </div>
    </section>
  );
}
