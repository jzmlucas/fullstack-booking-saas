import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function FinalCta() {
  return (
    <section id="final-cta" className="bg-[#FBFDFC] px-4 pb-16 sm:px-8 sm:pb-24" aria-labelledby="final-cta-title">
      <div className="relative mx-auto max-w-[1240px] overflow-hidden rounded-[1.75rem] bg-brand-dark px-5 py-9 text-white sm:rounded-[2.5rem] sm:px-10 sm:py-12 lg:px-14 lg:py-14">
        <div aria-hidden="true" className="landing-cta-orbit landing-cta-orbit-one" />
        <div aria-hidden="true" className="landing-cta-orbit landing-cta-orbit-two" />
        <div className="relative z-10 flex flex-col items-start justify-between gap-7 sm:flex-row sm:items-center sm:gap-8">
          <div className="max-w-[680px]">
            <h2 id="final-cta-title" className="text-[clamp(1.7rem,5vw,3rem)] font-bold leading-tight tracking-[-.055em]">Experimente uma agenda feita para acompanhar seu negócio.</h2>
            <p className="mt-3 text-xs leading-6 text-white/65 sm:text-sm">14 dias para testar. Só continue se fizer sentido. Sem cartão.</p>
          </div>
          <Link href="/cadastro" className="group inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-extrabold text-brand-ink shadow-xl transition hover:-translate-y-0.5 hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:w-auto sm:px-6">
            Começar teste grátis <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
