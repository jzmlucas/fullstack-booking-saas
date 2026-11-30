import { headers } from "next/headers";
import { NextRequest } from "next/server";
import { redirect, notFound } from "next/navigation";
import { getAccountSession, listEstablishments } from "./account-auth";
export async function serverAccount() {
  const h = await headers();
  const request = new NextRequest("http://localhost/painel", { headers: h });
  const account = await getAccountSession(request);
  if (!account) redirect("/painel/login");
  return account;
}
export async function legacyPanelRedirect(suffix = "") {
  const account = await serverAccount();
  const units = await listEstablishments(account.user_id);
  if (units.length === 0) redirect("/painel/estabelecimentos/novo");
  // Old links do not carry the tenant slug. Preserve the tenant already
  // selected in this session when possible, even for multi-establishment accounts.
  const sessionTenant = units.find((tenant) => tenant.slug === account.session_tenant_slug);
  if (sessionTenant) redirect(`/painel/${encodeURIComponent(sessionTenant.slug)}${suffix || (sessionTenant.role === "owner" ? "/metricas" : "/agenda")}`);
  if (units.length > 1) redirect("/painel/estabelecimentos");
  redirect(`/painel/${encodeURIComponent(units[0].slug)}${suffix || (units[0].role === "owner" ? "/metricas" : "/agenda")}`);
}
export async function authorizedEstablishment(slug: string) {
  const account = await serverAccount();
  const units = await listEstablishments(account.user_id);
  const tenant = units.find((t) => t.slug === slug);
  if (!tenant) notFound();
  return tenant;
}
