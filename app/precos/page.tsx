import type { Metadata } from "next";
import { Header } from "@/components/layout/site-header";
import { Footer } from "@/components/layout/site-footer";
import { PricingTable } from "@/components/features/marketing/pricing-table";
import { FAQ } from "@/components/features/marketing/faq";
import { CallToAction } from "@/components/features/marketing/call-to-action";

export const metadata: Metadata = {
  title: "Planos e preços para agenda online | FolhaAgenda",
  description: "Compare valores mensais, limites de profissionais e mensagens e recursos de cada plano do FolhaAgenda. Teste por 14 dias, sem cartão.",
  alternates: { canonical: "/precos" },
};

export default function PricingPage() {
  return (
    <div className="marketing-site min-h-screen overflow-x-clip bg-white text-ink antialiased selection:bg-brand-soft selection:text-brand-ink">
      <Header />
      <main className="pt-[72px] lg:pt-[82px]">
        <section className="border-b border-line bg-brand-soft px-5 py-14 sm:px-8 sm:py-16">
          <div className="mx-auto max-w-[1280px]">
            <h1 className="max-w-4xl text-4xl font-extrabold leading-[1.08] tracking-[-.04em] text-ink sm:text-6xl">
              Compare valores, limites e recursos de cada plano.
            </h1>
            <p className="mt-5 max-w-3xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
              Escolha conforme o tamanho da equipe e os recursos de que precisa. O teste dura 14 dias e não pede cartão. A contratação do plano é necessária para continuar usando o sistema após o teste.
            </p>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
              Se contratar durante o teste, confira a data do primeiro vencimento informada no fluxo da assinatura. Sem contratação até o fim do teste, a página pública deixa de aceitar novos agendamentos; o painel continua acessível para reativação.
            </p>
          </div>
        </section>
        <PricingTable />
        <FAQ />
        <CallToAction />
      </main>
      <Footer />
    </div>
  );
}
