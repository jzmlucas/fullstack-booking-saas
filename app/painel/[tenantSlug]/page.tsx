import { authorizedEstablishment } from "@/lib/panel-server";
import { redirect } from "next/navigation";

export default async function EstablishmentEntry({
  params,
  searchParams,
}: {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ novo?: string }>;
}) {
  const { tenantSlug } = await params;
  const { novo } = await searchParams;
  const tenant = await authorizedEstablishment(tenantSlug);
  const base = `/painel/${encodeURIComponent(tenant.slug)}`;

  if (novo === "1") redirect(`${base}/agenda?novo=1`);
  redirect(`${base}/${tenant.role === "owner" ? "metricas" : "agenda"}`);
}
