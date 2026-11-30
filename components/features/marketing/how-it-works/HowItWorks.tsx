import Link from "next/link";
import { ArrowRight, CalendarDays, Link2, MousePointerClick } from "lucide-react";

const steps = [
  { number: "01", icon: CalendarDays, title: "Prepare sua agenda", description: "Cadastre serviços, horários e as pessoas da equipe." },
  { number: "02", icon: Link2, title: "Compartilhe seu link", description: "Envie sua página de agendamento pelos canais que já utiliza." },
  { number: "03", icon: MousePointerClick, title: "Acompanhe os horários", description: "Veja os agendamentos reunidos no painel da operação." },
];

export function HowItWorks() {
  return (
    <section id="como-funciona" className="landing-section bg-white py-16 sm:py-24 lg:py-28" aria-labelledby="how-title">
      <div className="mx-auto max-w-[1240px] px-4 sm:px-8 lg:px-10">
        <div className="mx-auto max-w-[700px] text-center">
          <h2 id="how-title" className="landing-heading">Uma rotina organizada começa com três passos.</h2>
          <p className="landing-lead mx-auto mt-4 max-w-[52ch]">Configure o essencial uma vez. Depois, deixe o link de agendamento fazer parte do seu dia a dia.</p>
        </div>

        <ol className="landing-steps-grid relative mt-10 grid gap-3 md:mt-14 md:grid-cols-3 md:gap-5">
          {steps.map(({ number, icon: Icon, title, description }) => <li key={number} className="relative rounded-[1.5rem] border border-line bg-white p-5 shadow-[0_18px_55px_-48px_rgba(24,26,32,.4)] sm:rounded-[2rem] sm:p-7">
            <div className="flex items-center justify-between gap-3"><span className="relative z-10 grid h-12 w-12 place-items-center rounded-2xl border border-brand/20 bg-white text-brand-ink shadow-[0_0_0_7px_white]"><Icon className="h-5 w-5" aria-hidden="true" /></span><span className="text-xs font-extrabold tracking-[.16em] text-brand/80">{number}</span></div>
            <h3 className="mt-7 text-lg font-bold tracking-[-.04em] text-ink sm:text-xl">{title}</h3>
            <p className="mt-2 max-w-[36ch] text-sm leading-6 text-muted">{description}</p>
          </li>)}
        </ol>

        <div className="mt-8 flex justify-center"><Link href="/cadastro" className="group inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand-dark px-6 py-3 text-sm font-extrabold text-white transition hover:-translate-y-0.5 hover:shadow-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-dark">Começar meu teste <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link></div>
      </div>
    </section>
  );
}
