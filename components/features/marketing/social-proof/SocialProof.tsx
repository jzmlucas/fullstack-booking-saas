import { ShieldCheck } from "lucide-react";
import { socialProof, socialProofHasRealData } from "./social-proof-data";

export function SocialProof() {
  if (socialProofHasRealData) {
    return (
      <section aria-labelledby="social-proof-title" className="bg-white py-14 sm:py-20">
        <div className="mx-auto max-w-[1200px] px-5 sm:px-8">
          <h2 id="social-proof-title" className="text-center text-3xl font-extrabold text-ink">Quem usa o FolhaAgenda</h2>
          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {socialProof.testimonials.map((item) => <figure key={`${item.name}-${item.business}`} className="rounded-2xl border border-black/10 p-6"><blockquote className="text-muted">“{item.quote}”</blockquote><figcaption className="mt-4 font-bold text-ink">{item.name}<span className="block text-sm font-normal text-muted">{item.business}</span></figcaption></figure>)}
            {socialProof.metrics.map((item) => <div key={item.label} className="rounded-2xl border border-black/10 p-6 text-center"><p className="text-3xl font-extrabold text-brand-ink">{item.value}</p><p className="mt-2 text-sm text-muted">{item.label}</p></div>)}
            {socialProof.logos.map((item) => <div key={item.name} className="rounded-2xl border border-black/10 p-6 text-center"><img src={item.src} alt={item.name} className="mx-auto max-h-12 max-w-full" /></div>)}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Condições para experimentar o FolhaAgenda" className="border-y border-[#bde9dc] bg-[#E8F8F3] py-9 sm:py-12">
      <div className="mx-auto flex max-w-[1100px] flex-col items-center justify-center gap-4 px-5 text-center sm:flex-row sm:gap-10 sm:px-8">
        <ShieldCheck className="landing-float-slow h-7 w-7 shrink-0 text-brand-ink" aria-hidden="true" />
        <p className="text-lg font-extrabold text-ink">Teste grátis por 14 dias.</p>
        <p className="text-sm font-semibold text-muted">Sem cadastrar cartão.</p>
      </div>
    </section>
  );
}
