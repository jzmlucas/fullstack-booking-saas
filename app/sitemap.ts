import type { MetadataRoute } from "next";
import { pool, db } from "@/lib/db";
import { getAccessState } from "@/lib/billing-access";

export const revalidate = 3600;

const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || "https://folhaagenda.com.br").replace(/\/$/, "");

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const contentUpdated = new Date("2026-10-13T00:00:00-03:00");
  const entries: MetadataRoute.Sitemap = [
    { url: siteUrl, lastModified: contentUpdated },
    { url: `${siteUrl}/funcionalidades`, lastModified: contentUpdated },
    { url: `${siteUrl}/precos`, lastModified: contentUpdated },
    { url: `${siteUrl}/clubes-para-negocios`, lastModified: contentUpdated },
    { url: `${siteUrl}/clubes/portal`, lastModified: contentUpdated },
    { url: `${siteUrl}/sobre`, lastModified: contentUpdated },
    { url: `${siteUrl}/legal`, lastModified: contentUpdated },
    { url: `${siteUrl}/cookies`, lastModified: contentUpdated },
  ];

  try {
    if (pool) {
      const { rows } = await pool.query(
        `SELECT slug, updated_at, timezone, subscription_status, trial_ends_at, paid_until, promotional_access_until, past_due_since, current_period_end, asaas_subscription_id
           FROM tenants
          WHERE subscription_status IN ('trialing', 'active', 'past_due')
            AND COALESCE(is_demo, false) = false
          ORDER BY updated_at DESC`
      );

      for (const tenant of rows) {
        if (!getAccessState(tenant, now, tenant.timezone || "America/Sao_Paulo").allowed) continue;
        entries.push({
          url: `${siteUrl}/${tenant.slug}`,
          lastModified: tenant.updated_at ? new Date(tenant.updated_at) : now,
          changeFrequency: "daily",
          priority: 0.7,
        });
      }
    } else {
      for (const tenant of db.tenants) {
        if (!getAccessState(tenant, now, tenant.timezone || "America/Sao_Paulo").allowed) continue;
        entries.push({
          url: `${siteUrl}/${tenant.slug}`,
          lastModified: tenant.updated_at ? new Date(tenant.updated_at) : now,
          changeFrequency: "daily",
          priority: 0.7,
        });
      }
    }
  } catch {
    // Sitemap remains valid even when the database is temporarily unavailable.
  }

  return entries;
}
