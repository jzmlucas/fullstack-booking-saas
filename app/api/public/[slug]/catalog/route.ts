import { slugSchema } from "@/lib/api-validation";
import { db, pool } from "@/lib/db";
import { getPublicTenantSettings, publicBookingAccess } from "@/lib/public-access";
import { enforceRateLimit, publicRateLimitDimensions, RATE_LIMITS, rateLimitResponse } from "@/lib/rate-limit";
import { securityHeaders } from "@/lib/security";
import { findTenantBySlug } from "@/lib/server-data";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: rawSlug } = await params;
  const parsedSlug = slugSchema.safeParse(rawSlug);
  if (!parsedSlug.success) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const tenant = await findTenantBySlug(parsedSlug.data);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado" }, { status: 404 }));

  const billingAccess = publicBookingAccess(tenant);
  if (!billingAccess.allowed) {
    const contactPhone = tenant.whatsapp_phone == null ? tenant.contact_phone || null : tenant.whatsapp_phone || null;
    return securityHeaders(NextResponse.json({ error: billingAccess.reason, code: "SUBSCRIPTION_INACTIVE", tenant: { name: tenant.name, establishmentName: tenant.name, contactPhone } }, { status: 402 }));
  }

  const rate = await enforceRateLimit(request, RATE_LIMITS.publicRead,
    publicRateLimitDimensions(request, tenant.id));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));

  const settings = await getPublicTenantSettings(tenant);
  const includePrices = settings.show_prices_publicly;
  const includeBios = settings.show_professional_bios;

  if (pool) {
    const { rows } = await pool.query(
      `SELECT COALESCE(is_demo,false) AS is_demo, demo_expires_at,
              public_display_name, contact_phone, whatsapp_phone, public_logo_updated_at, (public_logo_webp IS NOT NULL) AS has_public_logo,
              public_cover_updated_at, (public_cover_webp IS NOT NULL) AS has_public_cover
         FROM tenants WHERE id = $1`,
      [tenant.id]
    );
    if (rows[0]?.is_demo && rows[0]?.demo_expires_at && new Date(rows[0].demo_expires_at) <= new Date()) {
      return securityHeaders(NextResponse.json({ error: "Esta demo expirou." }, { status: 410 }));
    }

    const [services, professionals, businessHours, clubServices, gallery] = await Promise.all([
      pool.query(`SELECT id, name, description, duration_minutes, buffer_before_minutes, buffer_after_minutes, price_cents, version,
                         CASE WHEN image_webp IS NOT NULL THEN '/api/public/' || $2 || '/services/' || id || '/image?v=' || EXTRACT(EPOCH FROM COALESCE(image_updated_at, NOW()))::bigint ELSE NULL END AS image_url
                    FROM services WHERE tenant_id = $1 AND is_active = true ORDER BY name`, [tenant.id, tenant.slug]),
      pool.query(
        `SELECT id, name,
                CASE
                  WHEN avatar_webp IS NOT NULL THEN '/api/public/' || $2 || '/professionals/' || id || '/image?v=' || EXTRACT(EPOCH FROM COALESCE(avatar_updated_at, NOW()))::bigint
                  ELSE avatar_url
                END AS avatar_url,
                bio, has_custom_schedule,
                ARRAY(SELECT ps.service_id FROM professional_services ps
                  WHERE ps.tenant_id=$1 AND ps.professional_id=professionals.id) AS service_ids
           FROM professionals
          WHERE tenant_id = $1 AND is_active = true
          ORDER BY name`,
        [tenant.id, tenant.slug]
      ),
      pool.query(`SELECT day_of_week, is_open, to_char(open_time,'HH24:MI') open_time, to_char(close_time,'HH24:MI') close_time FROM tenant_business_hours WHERE tenant_id=$1 ORDER BY day_of_week`, [tenant.id]),
      pool.query(`SELECT DISTINCT b.service_id, s.name AS service_name, p.name AS plan_name
                    FROM club_plan_benefits b JOIN club_plans p ON p.tenant_id=b.tenant_id AND p.id=b.plan_id
                    LEFT JOIN services s ON s.tenant_id=b.tenant_id AND s.id=b.service_id
                   WHERE b.tenant_id=$1 AND p.status='published' AND b.benefit_type IN ('credits','unlimited')`, [tenant.id]),
      pool.query(`SELECT id, position, updated_at FROM tenant_gallery_images WHERE tenant_id=$1 ORDER BY position, id`, [tenant.id]).catch((error) => {
        if ((error as { code?: string }).code === "42P01") return { rows: [] };
        throw error;
      }),
    ]);
    const publicName = rows[0]?.public_display_name || tenant.name;
    const logoUrl = rows[0]?.has_public_logo
      ? `/api/public/${encodeURIComponent(tenant.slug)}/branding/logo?v=${rows[0]?.public_logo_updated_at ? new Date(rows[0].public_logo_updated_at).getTime() : ""}`
      : null;
    const weeklyHours = Array.from({ length: 7 }, (_, day_of_week) => businessHours.rows.find((hour) => Number(hour.day_of_week) === day_of_week) || { day_of_week, is_open: false, open_time: null, close_time: null });
    return securityHeaders(NextResponse.json({
      tenant: {
        id: tenant.id, slug: tenant.slug, name: publicName, establishmentName: tenant.name,
        address: { postalCode: tenant.address_postal_code, street: tenant.address_street, number: tenant.address_number, complement: tenant.address_complement, neighborhood: tenant.address_neighborhood, city: tenant.address_city, state: tenant.address_state, latitude: tenant.address_latitude, longitude: tenant.address_longitude },
        description: tenant.description, logo_url: logoUrl, primary_color: tenant.primary_color,
        theme_preset: tenant.theme_preset, contactPhone: rows[0]?.whatsapp_phone == null ? rows[0]?.contact_phone || null : rows[0]?.whatsapp_phone || null,
        cover_url: rows[0]?.has_public_cover ? `/api/public/${encodeURIComponent(tenant.slug)}/branding/cover?v=${rows[0]?.public_cover_updated_at ? new Date(rows[0].public_cover_updated_at).getTime() : ""}` : null,
        timezone: tenant.timezone, slot_step_minutes: tenant.slot_step_minutes,
        min_lead_hours: tenant.min_lead_hours, max_lead_days: tenant.max_lead_days,
        onlineBookingEnabled: settings.online_booking_enabled,
        showPricesPublicly: settings.show_prices_publicly,
        showProfessionalBios: settings.show_professional_bios,
        collectCustomerEmail: settings.collect_customer_email,
        requireCustomerEmail: settings.require_customer_email,
        allowCustomerCancellation: settings.allow_customer_cancellation,
        allowCustomerReschedule: settings.allow_customer_reschedule,
      },
      settings: {
        online_booking_enabled: settings.online_booking_enabled,
        show_prices_publicly: settings.show_prices_publicly,
        show_professional_bios: settings.show_professional_bios,
        collect_customer_email: settings.collect_customer_email,
        require_customer_email: settings.require_customer_email,
        whatsapp_reminders_enabled: settings.whatsapp_reminders_enabled,
        allow_customer_cancellation: settings.allow_customer_cancellation,
        allow_customer_reschedule: settings.allow_customer_reschedule,
        google_review_prompt_enabled: settings.google_review_prompt_enabled,
        google_review_url: settings.google_review_prompt_enabled ? settings.google_review_url : null,
      },
      businessHours: weeklyHours,
      gallery: gallery.rows.map((image) => ({ id: image.id, position: image.position, url: `/api/public/${encodeURIComponent(tenant.slug)}/gallery/${image.id}?v=${new Date(image.updated_at).getTime()}` })),
      services: services.rows.map((service) => ({ ...service, clubBenefits: clubServices.rows.filter((benefit) => benefit.service_id === service.id || benefit.service_id === null).map((benefit) => benefit.service_id === null ? `${benefit.plan_name} (todos os serviços)` : benefit.plan_name), price_cents: includePrices ? service.price_cents : undefined })),
      professionals: professionals.rows.map((professional) => ({ ...professional, bio: includeBios ? professional.bio : null })),
    }));
  }

  return securityHeaders(NextResponse.json({
    tenant: {
      id: tenant.id, slug: tenant.slug, name: tenant.public_display_name || tenant.name,
      establishmentName: tenant.name, description: tenant.description,
      address: { postalCode: tenant.address_postal_code, street: tenant.address_street, number: tenant.address_number, complement: tenant.address_complement, neighborhood: tenant.address_neighborhood, city: tenant.address_city, state: tenant.address_state, latitude: tenant.address_latitude, longitude: tenant.address_longitude },
      logo_url: tenant.logo_url || null, primary_color: tenant.primary_color,
      theme_preset: tenant.theme_preset, contactPhone: tenant.whatsapp_phone == null ? tenant.contact_phone || null : tenant.whatsapp_phone || null, timezone: tenant.timezone,
      slot_step_minutes: tenant.slot_step_minutes, min_lead_hours: tenant.min_lead_hours, max_lead_days: tenant.max_lead_days,
      onlineBookingEnabled: settings.online_booking_enabled, showPricesPublicly: settings.show_prices_publicly,
      showProfessionalBios: settings.show_professional_bios, collectCustomerEmail: settings.collect_customer_email,
      requireCustomerEmail: settings.require_customer_email, allowCustomerCancellation: settings.allow_customer_cancellation,
      allowCustomerReschedule: settings.allow_customer_reschedule,
    },
    settings: {
      online_booking_enabled: settings.online_booking_enabled,
      show_prices_publicly: settings.show_prices_publicly,
      show_professional_bios: settings.show_professional_bios,
      collect_customer_email: settings.collect_customer_email,
      require_customer_email: settings.require_customer_email,
      whatsapp_reminders_enabled: settings.whatsapp_reminders_enabled,
      allow_customer_cancellation: settings.allow_customer_cancellation,
      allow_customer_reschedule: settings.allow_customer_reschedule,
      google_review_prompt_enabled: settings.google_review_prompt_enabled,
      google_review_url: settings.google_review_prompt_enabled ? settings.google_review_url : null,
    },
    businessHours: Array.from({ length: 7 }, (_, day_of_week) => db.tenantBusinessHours.find((hour) => hour.tenant_id === tenant.id && hour.day_of_week === day_of_week) || { day_of_week, is_open: false, open_time: null, close_time: null }),
    gallery: [],
    services: db.services.filter(s => s.tenant_id === tenant.id && s.is_active).map(({ tenant_id, is_active, ...rest }) => ({ ...rest, clubBenefits: [], price_cents: includePrices ? rest.price_cents : undefined })),
    professionals: db.professionals.filter(p => p.tenant_id === tenant.id && p.is_active).map(({ tenant_id, is_active, ...rest }) => ({ ...rest,
      bio: includeBios ? rest.bio : null,
      service_ids: db.professionalServices.filter((link) => link.tenant_id === tenant.id && link.professional_id === rest.id).map((link) => link.service_id) })),
  }));
}
