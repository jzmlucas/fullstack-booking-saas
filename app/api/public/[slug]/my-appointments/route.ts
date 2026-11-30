import { NextRequest, NextResponse } from "next/server";
import { db, pool } from "@/lib/db";
import { findTenantBySlug } from "@/lib/server-data";
import { bookingActorFromRequest, noStoreResponse, securityHeaders } from "@/lib/security";
import { enforceRateLimit, publicRateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { normalizePhoneE164 } from "@/lib/utils";
import { z } from "zod";

const phoneSchema = z.object({ phone: z.string().trim().min(8).max(30) }).strict();

const appointmentSelect = `a.id,a.start_at,a.end_at,a.service_name,a.duration_minutes,a.price_cents,
        a.status,a.cancel_token,
        CASE WHEN a.reminder_offset_minutes IS NULL THEN a.reminder_due_at IS NOT NULL ELSE a.reminder_enabled END AS reminder_enabled,
        a.reminder_offset_minutes,
        CASE WHEN a.reminder_offset_minutes IS NULL AND (NOT COALESCE(ts.whatsapp_reminders_enabled,false) OR NOT COALESCE(c.consent_messages,false))
          THEN 'calendar' ELSE a.reminder_channel END AS reminder_channel,
        a.reminder_sent_at,
        p.name AS professional_name`;

function presentation(tenant: Awaited<ReturnType<typeof findTenantBySlug>>) {
  return { timezone: tenant?.timezone || "America/Sao_Paulo", tenantName: tenant?.public_display_name || tenant?.name,
    primaryColor: tenant?.primary_color, themePreset: tenant?.theme_preset };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 }));
  const actor = bookingActorFromRequest(request);
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicManage,
    publicRateLimitDimensions(request, tenant.id, { type: "actor", value: actor.actorId }));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));
  const tenantPresentation = presentation(tenant);

  if (pool) {
    const result = await pool.query(`SELECT ${appointmentSelect}
      FROM appointments a JOIN professionals p ON p.tenant_id=a.tenant_id AND p.id=a.professional_id
      LEFT JOIN tenant_settings ts ON ts.tenant_id=a.tenant_id
      LEFT JOIN customers c ON c.tenant_id=a.tenant_id AND c.id=a.customer_id
      WHERE a.tenant_id=$1 AND a.status NOT IN ('hold','expired') AND a.history_expires_at>NOW()
        AND (a.hold_actor_id=$2 OR c.phone=$3)
      ORDER BY a.start_at DESC LIMIT 100`, [tenant.id, actor.actorId, null]);
    return noStoreResponse(NextResponse.json({ appointments: result.rows, requiresPhone: !result.rows.length, ...tenantPresentation }));
  }
  const appointments = db.appointments.filter((item) => item.tenant_id === tenant.id && item.hold_actor_id === actor.actorId && item.status !== "hold" && item.status !== "expired" && (!item.history_expires_at || new Date(item.history_expires_at) > new Date()))
    .sort((a, b) => b.start_at.localeCompare(a.start_at)).slice(0, 100)
    .map(({ id, start_at, end_at, service_name, duration_minutes, price_cents, status, cancel_token, reminder_enabled, reminder_offset_minutes, reminder_channel, professional_name }) =>
      ({ id, start_at, end_at, service_name, duration_minutes, price_cents, status, cancel_token, reminder_enabled, reminder_offset_minutes, reminder_channel, professional_name }));
  return noStoreResponse(NextResponse.json({ appointments, requiresPhone: !appointments.length, ...tenantPresentation }));
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado." }, { status: 404 }));
  const parsed = phoneSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return securityHeaders(NextResponse.json({ error: "Informe um telefone válido." }, { status: 400 }));
  let phone: string;
  try { phone = normalizePhoneE164(parsed.data.phone); } catch { return securityHeaders(NextResponse.json({ error: "Informe um telefone válido." }, { status: 400 })); }
  if (!phone) return securityHeaders(NextResponse.json({ error: "Informe um telefone válido." }, { status: 400 }));
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicManage,
    publicRateLimitDimensions(request, tenant.id, { type: "actor", value: `phone:${phone}` }));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));
  if (pool) {
    const result = await pool.query(`SELECT ${appointmentSelect}
      FROM appointments a JOIN professionals p ON p.tenant_id=a.tenant_id AND p.id=a.professional_id
      LEFT JOIN tenant_settings ts ON ts.tenant_id=a.tenant_id
      JOIN customers c ON c.tenant_id=a.tenant_id AND c.id=a.customer_id
      WHERE a.tenant_id=$1 AND c.phone=$2 AND a.status NOT IN ('hold','expired') AND a.history_expires_at>NOW()
      ORDER BY a.start_at DESC LIMIT 100`, [tenant.id, phone]);
    return noStoreResponse(NextResponse.json({ appointments: result.rows, requiresPhone: false, ...presentation(tenant) }));
  }
  const appointments = db.appointments.filter((item) => item.tenant_id === tenant.id && item.customer_phone === phone && item.status !== "hold" && item.status !== "expired" && (!item.history_expires_at || new Date(item.history_expires_at) > new Date()))
    .sort((a, b) => b.start_at.localeCompare(a.start_at)).slice(0, 100)
    .map(({ id, start_at, end_at, service_name, duration_minutes, price_cents, status, cancel_token, reminder_enabled, reminder_offset_minutes, reminder_channel, professional_name }) =>
      ({ id, start_at, end_at, service_name, duration_minutes, price_cents, status, cancel_token, reminder_enabled, reminder_offset_minutes, reminder_channel, professional_name }));
  return noStoreResponse(NextResponse.json({ appointments, requiresPhone: false, ...presentation(tenant) }));
}
