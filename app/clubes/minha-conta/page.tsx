import type { Metadata } from "next";
import ClubPortalExperience from "@/components/features/clubs/club-portal";

export const metadata: Metadata = {
  title: "Minha conta | FolhaAgenda Clubes",
  description: "Acompanhe suas assinaturas e benefícios do FolhaAgenda Clubes.",
  robots: { index: false, follow: false },
  alternates: { canonical: "/clubes/minha-conta" },
};

export default function ClubAccountPage() {
  return <ClubPortalExperience initialSlug="" initialPlanSlug="" accountOnly />;
}
