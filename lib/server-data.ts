import { pool, db } from "./db";
import { Tenant } from "./types";

export async function findTenantBySlug(slug: string): Promise<Tenant | null> {
  if (pool) {
    try {
    const { rows } = await pool.query(
      `SELECT id, slug,
              COALESCE(public_display_name, name) AS name,
              description,
              CASE
                WHEN public_logo_webp IS NOT NULL THEN '/api/public/' || slug || '/branding/logo'
                ELSE logo_url
              END AS logo_url,
              public_display_name, public_logo_updated_at, primary_color, theme_preset,
              timezone, plan, subscription_status, asaas_customer_id, asaas_subscription_id, contact_phone, whatsapp_phone,
              address_postal_code, address_street, address_number, address_complement, address_neighborhood, address_city, address_state,
              address_latitude, address_longitude,
              slot_step_minutes, min_lead_hours, max_lead_days, trial_ends_at,
              paid_until, promotional_access_until, past_due_since, current_period_start, current_period_end,
              created_at, updated_at
         FROM tenants
        WHERE slug = $1
           OR EXISTS (
             SELECT 1
               FROM tenant_slug_history h
              WHERE h.tenant_id = tenants.id
                AND h.slug = $1
           )
        ORDER BY CASE WHEN slug = $1 THEN 0 ELSE 1 END
        LIMIT 1`,
      [slug]
    );
    return (rows[0] as Tenant | undefined) ?? null;
    } catch (error) {
      console.error("[tenant-lookup] PostgreSQL query failed", {
        code: (error as { code?: string })?.code || "UNKNOWN",
      });
      throw new TenantDatabaseUnavailableError();
    }
  }

  return db.tenants.find((tenant) => tenant.slug === slug)
    ?? (() => {
      const history = db.tenantSlugHistory.find((entry) => entry.slug === slug);
      return history ? (db.tenants.find((tenant) => tenant.id === history.tenant_id) ?? null) : null;
    })();
}

export class TenantDatabaseUnavailableError extends Error {
  constructor() {
    super("O banco de dados está temporariamente indisponível.");
    this.name = "TenantDatabaseUnavailableError";
  }
}

export async function findTenantById(tenantId: string): Promise<Tenant | null> {
  if (pool) {
    const { rows } = await pool.query(
      `SELECT id, slug, name, description,
              CASE WHEN public_logo_webp IS NOT NULL THEN '/api/public/' || slug || '/branding/logo' ELSE logo_url END AS logo_url,
              public_display_name, public_logo_updated_at, primary_color, theme_preset,
              timezone, plan, subscription_status, asaas_customer_id, asaas_subscription_id, contact_phone, whatsapp_phone,
              address_postal_code, address_street, address_number, address_complement, address_neighborhood, address_city, address_state,
              address_latitude, address_longitude,
              slot_step_minutes, min_lead_hours, max_lead_days, trial_ends_at,
              paid_until, promotional_access_until, past_due_since, current_period_start, current_period_end,
              created_at, updated_at
         FROM tenants
        WHERE id = $1
        LIMIT 1`,
      [tenantId]
    );
    return (rows[0] as Tenant | undefined) ?? null;
  }

  return db.tenants.find((tenant) => tenant.id === tenantId) ?? null;
}
