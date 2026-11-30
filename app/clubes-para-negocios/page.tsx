import type { Metadata } from "next";
import ClubesLanding from "@/components/features/clubs/business-landing";

export const metadata: Metadata = {
  title: "Clubes de assinatura para negócios",
  alternates: { canonical: "/clubes-para-negocios" },
  description: "Crie clubes de assinatura, defina benefícios e limites de uso e avalie custos e receita com as premissas do seu negócio.",
  openGraph: {
    title: "Clubes de assinatura para negócios",
    description: "Crie planos recorrentes, organize benefícios e acompanhe assinaturas em um só lugar.",
    type: "website",
  },
};
export default function Page() { return <ClubesLanding />; }
