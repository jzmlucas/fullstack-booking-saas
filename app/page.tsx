import { LandingExperience } from "@/components/features/marketing/landing-experience/LandingExperience";
import { Footer } from "@/components/layout/site-footer/Footer";
import { HowItWorks } from "@/components/features/marketing/how-it-works/HowItWorks";
import { FinalCta } from "@/components/features/marketing/final-cta/FinalCta";
import { FloatingCta } from "@/components/features/marketing/floating-cta/FloatingCta";
import { landingFaqItems } from "@/components/features/marketing/faq/faq-data";
import { Header } from "@/components/layout/site-header/Header";
import { HeroSection } from "@/components/features/marketing/hero-section/HeroSection";
import { FAQ } from "@/components/features/marketing/faq/FAQ";
import { headers } from "next/headers";

import type { Metadata } from "next";

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://folhaagenda.com.br").replace(/\/$/, "");

export const metadata: Metadata = {
  title: "Agenda online para organizar seus atendimentos | FolhaAgenda",
  description: "Organize agendamentos, equipe e clientes em uma agenda online. Configure lembretes pelo WhatsApp, clubes de assinatura e reengajamento conforme seu plano. Teste grátis por 14 dias.",
  alternates: { canonical: "/" },
};

const landingStructuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${siteUrl}/#organization`,
      name: "FolhaAgenda",
      url: siteUrl,
      logo: `${siteUrl}/favicons/favicon-32x32.png`,
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${siteUrl}/#software`,
      name: "FolhaAgenda",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description: "Plataforma de agenda online para organizar agendamentos, equipe e clientes, com lembretes pelo WhatsApp, clubes de assinatura e recursos de reengajamento conforme plano e configuração.",
      url: siteUrl,
      publisher: { "@id": `${siteUrl}/#organization` },
    },
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      name: "FolhaAgenda",
      url: siteUrl,
      inLanguage: "pt-BR",
      publisher: { "@id": `${siteUrl}/#organization` },
    },
    {
      "@type": "WebPage",
      "@id": `${siteUrl}/#webpage`,
      name: "Agenda online para organizar seus atendimentos | FolhaAgenda",
      url: siteUrl,
      isPartOf: { "@id": `${siteUrl}/#website` },
      about: { "@id": `${siteUrl}/#software` },
      inLanguage: "pt-BR",
    },
    {
      "@type": "FAQPage",
      "@id": `${siteUrl}/#faq`,
      mainEntity: landingFaqItems.map(([name, text]) => ({ "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text } })),
    },
  ],
};

export default async function LandingPage() {
  const nonce = (await headers()).get("x-nonce") || undefined;
  return (
    <div className="marketing-site landing-page min-h-screen overflow-x-clip bg-white text-ink antialiased selection:bg-brand-soft selection:text-brand-ink">
      <script
        nonce={nonce}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(landingStructuredData),
        }}
      />
      <Header />
      <main>
        <HeroSection />
        <LandingExperience />
        <HowItWorks />
        <FinalCta />
        <FAQ />
      </main>
      <Footer />
      <FloatingCta />
    </div>
  );
}
