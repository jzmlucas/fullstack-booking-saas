import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { findTenantBySlug, TenantDatabaseUnavailableError } from "@/lib/server-data";
import { getAccessState } from "@/lib/billing-access";
import PublicBookingClient from "@/components/features/booking/public-booking";

const getTenant = cache(findTenantBySlug);

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  let tenant;
  try { tenant = await getTenant(slug); }
  catch (error) {
    if (!(error instanceof TenantDatabaseUnavailableError)) throw error;
    return { title: "Agenda temporariamente indisponível | FolhaAgenda", robots: { index: false, follow: false } };
  }

  if (!tenant) {
    return {
      title: "Estabelecimento não encontrado",
      description: "A agenda solicitada não está disponível.",
      robots: { index: false, follow: false },
    };
  }

  const access = getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo");
  const title = `${tenant.name} | Agendamento online`;
  const description =
    tenant.description?.trim() ||
    `Agende seu horário com ${tenant.name} de forma rápida e online. Escolha o serviço, profissional, data e horário disponíveis.`;

  return {
    title,
    description,
    alternates: { canonical: `/${tenant.slug}` },
    openGraph: {
      type: "website",
      locale: "pt_BR",
      title,
      description,
      url: `/${tenant.slug}`,
      ...(tenant.logo_url
        ? {
            images: [
              {
                url: tenant.logo_url,
                alt: `Logo de ${tenant.name}`,
              },
            ],
          }
        : {}),
    },
    twitter: {
      card: "summary",
      title,
      description,
      ...(tenant.logo_url ? { images: [tenant.logo_url] } : {}),
    },
    robots: {
      index: access.allowed,
      follow: access.allowed,
      googleBot: {
        index: access.allowed,
        follow: access.allowed,
        "max-image-preview": "large",
      },
    },
  };
}

export default async function PublicBookingPage({ params }: Props) {
  const { slug } = await params;
  let tenant;
  try { tenant = await getTenant(slug); }
  catch (error) {
    if (!(error instanceof TenantDatabaseUnavailableError)) throw error;
    return <main className="grid min-h-screen place-items-center bg-canvas p-5"><section role="alert" className="w-full max-w-lg rounded-2xl border border-line bg-white p-7 text-center shadow-sm"><h1 className="text-xl font-bold text-ink">Agenda temporariamente indisponível</h1><p className="mt-3 text-sm leading-6 text-muted">Não conseguimos conectar ao banco de dados agora. Tente novamente em alguns instantes.</p></section></main>;
  }

  if (!tenant) notFound();
  if (tenant.slug !== slug) permanentRedirect(`/${tenant.slug}`);

  return <PublicBookingClient slug={tenant.slug} />;
}
