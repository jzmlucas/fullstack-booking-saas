import ClubPortalExperience from "@/components/features/clubs/club-portal";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Encontrar clubes de assinatura | FolhaAgenda",
  robots: { index: true, follow: true },
  alternates: { canonical: "/clubes/portal" },
  description: "Descubra clubes de negócios locais, compare benefícios e acesse sua conta para acompanhar assinaturas.",
};

export default function ClubPortalPage() {
  return <ClubPortalExperience initialSlug="" initialPlanSlug="" />;
}
