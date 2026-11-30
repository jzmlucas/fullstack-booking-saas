import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { findTenantBySlug } from "@/lib/server-data";
import ClubPortalExperience from "@/components/features/clubs/club-portal";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ plano?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return { title: "Clubes não encontrados", robots: { index: false, follow: false } };
  return {
    title: `Clubes de ${tenant.name} | FolhaAgenda`,
    description: `Conheça os clubes de assinatura de ${tenant.name}, veja os benefícios e participe pelo celular.`,
    alternates: { canonical: `/${tenant.slug}/clubes` },
    openGraph: { title: `Clubes de ${tenant.name}`, description: `Conheça os clubes de assinatura de ${tenant.name}.`, url: `/${tenant.slug}/clubes` },
  };
}

export default async function PublicClubsPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { plano } = await searchParams;
  const tenant = await findTenantBySlug(slug);
  if (!tenant) notFound();
  if (tenant.slug !== slug) permanentRedirect(`/${tenant.slug}/clubes${plano ? `?plano=${encodeURIComponent(plano)}` : ""}`);
  return <ClubPortalExperience initialSlug={tenant.slug} initialPlanSlug={plano || ""} />;
}
