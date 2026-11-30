import type { Metadata } from "next";
import { Header } from "@/components/layout/site-header";
import { Footer } from "@/components/layout/site-footer";
import { FeatureGrid } from "@/components/features/marketing/feature-grid";
import { NoShowsSection } from "@/components/features/marketing/no-shows-section";
import { ClubsSection } from "@/components/features/marketing/clubs-section";
import { CallToAction } from "@/components/features/marketing/call-to-action";

export const metadata: Metadata = {
  title: "Funcionalidades para negócios de serviços | FolhaAgenda",
  description: "Veja como apresentar serviços, permitir agendamentos online e organizar agenda, equipe, clientes e clubes de assinatura no FolhaAgenda.",
  alternates: { canonical: "/funcionalidades" },
};

export default function FeaturesPage() {
  return (
    <div className="marketing-site min-h-screen overflow-x-clip bg-white text-ink antialiased selection:bg-brand-soft selection:text-brand-ink">
      <Header />
      <main className="pt-[72px] lg:pt-[82px]">
        <section className="border-b border-line bg-white px-5 py-14 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-[1280px]">
            <h1 className="max-w-4xl text-4xl font-extrabold leading-[1.08] tracking-[-.04em] text-ink sm:text-6xl">
              Veja como o FolhaAgenda organiza o atendimento do seu negócio.
            </h1>
            <p className="mt-5 max-w-3xl text-base leading-7 text-muted sm:text-lg sm:leading-8">
              Apresente serviços, preços e horários para o cliente escolher e confirmar um agendamento. No painel, organize a agenda e acompanhe as informações da equipe e dos clientes. Nos clubes, assinantes elegíveis também podem usar uma carteirinha digital com QR temporário de uso único. Os recursos variam conforme o plano.
            </p>
            <nav aria-label="Nesta página" className="mt-8 flex flex-wrap gap-x-7 gap-y-3 border-t border-line pt-5 text-sm font-semibold text-muted">
              <a href="#funcionalidades" className="hover:text-brand-dark">Agenda e clientes</a>
              <a href="#automacoes" className="hover:text-brand-dark">WhatsApp</a>
              <a href="#clubes" className="hover:text-brand-dark">Clubes de assinatura</a>
            </nav>
          </div>
        </section>
        <FeatureGrid />
        <NoShowsSection />
        <ClubsSection />
        <CallToAction />
      </main>
      <Footer />
    </div>
  );
}
