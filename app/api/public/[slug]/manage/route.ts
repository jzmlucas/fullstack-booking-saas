import { NextRequest, NextResponse } from "next/server";
import { db, pool } from "@/lib/db";
import { findTenantBySlug } from "@/lib/server-data";
import { BookingEngine } from "@/lib/core/booking-engine";
import { parseJson } from "@/lib/api-validation";
import { ManageSchema } from "@/lib/schemas";
import { securityHeaders } from "@/lib/security";
import { enforceRateLimit, publicRateLimitDimensions, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { getPublicTenantSettings } from "@/lib/public-access";
import { recordCustomerMessageConsent } from "@/lib/customer-message-consent";

function validSlug(slug: string) { return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug); }

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!validSlug(slug)) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado" }, { status: 404 }));
  const settings = await getPublicTenantSettings(tenant);

  const token = new URL(request.url).searchParams.get("token") || "";
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicManage,
    publicRateLimitDimensions(request, tenant.id, { type: "token", value: token.slice(0, 128) }));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));
  if (!/^(?:[a-f0-9]{64}|tok_[A-Za-z0-9_-]{8,128})$/i.test(token)) return securityHeaders(NextResponse.json({ error: "Este link de agendamento é inválido. Peça um novo link ao estabelecimento." }, { status: 400 }));

  if (pool) {
    const { rows } = await pool.query(
      `SELECT a.id, a.tenant_id, a.professional_id, a.service_id, a.start_at, a.end_at,
              a.service_name, a.duration_minutes, a.price_cents, a.service_version,
              a.status, a.notes, a.cancel_token_expires_at, a.created_at, a.updated_at,
              a.reminder_enabled, a.reminder_offset_minutes, a.reminder_channel, a.reminder_sent_at,
              p.name AS professional_name, CASE WHEN p.avatar_webp IS NOT NULL THEN '/api/public/' || t.slug || '/professionals/' || p.id || '/image?v=' || EXTRACT(EPOCH FROM COALESCE(p.avatar_updated_at, NOW()))::bigint ELSE p.avatar_url END AS professional_avatar_url,
              p.bio AS professional_bio, t.name AS tenant_name, t.slug, t.logo_url,
              c.name AS customer_name, c.phone AS customer_phone, c.email AS customer_email,
              c.consent_messages AS customer_consent_messages
         FROM appointments a
         JOIN professionals p ON p.id = a.professional_id
         JOIN tenants t ON t.id = a.tenant_id
         LEFT JOIN customers c ON c.id = a.customer_id
        WHERE a.tenant_id = $1 AND a.cancel_token = $2 AND a.cancel_token_expires_at > NOW()
        LIMIT 1`,
      [tenant.id, token]
    );
    if (!rows[0]) return securityHeaders(NextResponse.json({ error: "Agendamento não encontrado" }, { status: 404 }));
    const row = rows[0];
    return securityHeaders(NextResponse.json({
      appointment: row,
      professional: { id: row.professional_id, name: row.professional_name, avatar_url: row.professional_avatar_url, bio: settings.show_professional_bios ? row.professional_bio : null },
      tenant: { name: row.tenant_name, slug: row.slug, logo_url: row.logo_url },
      settings: { allowCustomerCancellation: settings.allow_customer_cancellation, allowCustomerReschedule: settings.allow_customer_reschedule },
    }));
  }

  const appointment = db.appointments.find(a => a.tenant_id === tenant.id && a.cancel_token === token && (!a.cancel_token_expires_at || new Date(a.cancel_token_expires_at) > new Date()));
  if (!appointment) return securityHeaders(NextResponse.json({ error: "Agendamento não encontrado" }, { status: 404 }));
  const professional = db.professionals.find(p => p.id === appointment.professional_id);
  const { cancel_token, idempotency_key, hold_actor_id, ...safeAppointment } = appointment;
  const customer = db.customers.find((item) => item.id === appointment.customer_id && item.tenant_id === tenant.id);
  return securityHeaders(NextResponse.json({ appointment: { ...safeAppointment, customer_consent_messages: customer?.consent_messages === true }, professional: professional ? { ...professional, bio: settings.show_professional_bios ? professional.bio : null } : professional, tenant: { name: tenant.name, slug: tenant.slug, logo_url: tenant.logo_url }, settings: { allowCustomerCancellation: settings.allow_customer_cancellation, allowCustomerReschedule: settings.allow_customer_reschedule } }));
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!validSlug(slug)) return securityHeaders(NextResponse.json({ error: "Estabelecimento inválido." }, { status: 400 }));
  const tenant = await findTenantBySlug(slug);
  if (!tenant) return securityHeaders(NextResponse.json({ error: "Estabelecimento não encontrado" }, { status: 404 }));
  const settings = await getPublicTenantSettings(tenant);
  const rate = await enforceRateLimit(request, RATE_LIMITS.publicManage,
    publicRateLimitDimensions(request, tenant.id));
  if (!rate.allowed) return securityHeaders(rateLimitResponse(rate));

  try {
    const parsed = await parseJson(request, ManageSchema);
    if (!parsed.ok) return securityHeaders(NextResponse.json({ error: parsed.error }, { status: 400 }));
    const { token, action, reason, startAt, professionalId, serviceId, serviceVersion } = parsed.data;

    if (action === "reminder") {
      const enabled = parsed.data.reminderEnabled === true;
      const offset = parsed.data.reminderOffsetMinutes ?? 60;
      if (pool) {
        const result = await pool.query(`UPDATE appointments a
          SET reminder_enabled=$3, reminder_offset_minutes=$4,
              reminder_channel=CASE WHEN $5::boolean AND c.consent_messages THEN 'whatsapp' ELSE 'calendar' END,
              reminder_due_at=CASE WHEN $3::boolean AND $5::boolean AND c.consent_messages AND a.reminder_sent=false
                THEN a.start_at - ($4::integer * INTERVAL '1 minute') ELSE NULL END,
              reminder_lock_at=NULL, updated_at=NOW()
          FROM customers c WHERE a.tenant_id=$1 AND a.cancel_token=$2 AND a.cancel_token_expires_at>NOW()
            AND a.customer_id=c.id AND c.tenant_id=a.tenant_id AND a.status='confirmed' AND a.start_at>NOW()
          RETURNING a.reminder_enabled,a.reminder_offset_minutes,a.reminder_channel,a.reminder_sent_at`,
          [tenant.id, token, enabled, offset, settings.whatsapp_reminders_enabled]);
        if (!result.rows[0]) return securityHeaders(NextResponse.json({ error: "Agendamento ativo não encontrado." }, { status: 404 }));
        return securityHeaders(NextResponse.json({ success: true, reminder: result.rows[0] }));
      }
      const appointment = db.appointments.find((item) => item.tenant_id === tenant.id && item.cancel_token === token && item.status === "confirmed" && new Date(item.start_at) > new Date());
      if (!appointment) return securityHeaders(NextResponse.json({ error: "Agendamento ativo não encontrado." }, { status: 404 }));
      appointment.reminder_enabled = enabled;
      appointment.reminder_offset_minutes = offset;
      const customer = db.customers.find((item) => item.id === appointment.customer_id && item.tenant_id === tenant.id);
      appointment.reminder_channel = settings.whatsapp_reminders_enabled && customer?.consent_messages ? "whatsapp" : "calendar";
      return securityHeaders(NextResponse.json({ success: true, reminder: { reminder_enabled: enabled, reminder_offset_minutes: offset, reminder_channel: appointment.reminder_channel } }));
    }

    if (action === "disable_messages") {
      if (pool) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const current = await client.query(
            `SELECT id, customer_id FROM appointments
              WHERE tenant_id=$1 AND cancel_token=$2 AND cancel_token_expires_at > NOW()
              FOR UPDATE`,
            [tenant.id, token],
          );
          const appointment = current.rows[0];
          if (!appointment?.customer_id) {
            await client.query("ROLLBACK");
            return securityHeaders(NextResponse.json({ error: "Agendamento não encontrado." }, { status: 404 }));
          }
          const customerResult = await client.query(
            `SELECT consent_messages FROM customers WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
            [tenant.id, appointment.customer_id],
          );
          const previous = customerResult.rows[0]?.consent_messages === true;
          await client.query(
            `UPDATE customers SET consent_messages=false WHERE tenant_id=$1 AND id=$2`,
            [tenant.id, appointment.customer_id],
          );
          if (previous) {
            await recordCustomerMessageConsent(client, {
              tenantId: tenant.id,
              customerId: appointment.customer_id,
              actorId: "public-manage-link",
              actorType: "system",
              consented: false,
              previous: true,
              source: "public_manage_link",
              noticeVersion: "public-manage-whatsapp-v1",
              context: { appointment_id: String(appointment.id) },
            });
          }
          await client.query("COMMIT");
          return securityHeaders(NextResponse.json({ success: true, message: "As mensagens pelo WhatsApp deste estabelecimento foram desativadas para este contato." }));
        } catch {
          await client.query("ROLLBACK").catch(() => {});
          return securityHeaders(NextResponse.json({ error: "Não foi possível atualizar esta preferência." }, { status: 500 }));
        } finally {
          client.release();
        }
      }

      const appointment = db.appointments.find((item) => item.tenant_id === tenant.id && item.cancel_token === token && (!item.cancel_token_expires_at || new Date(item.cancel_token_expires_at) > new Date()));
      if (!appointment?.customer_id) return securityHeaders(NextResponse.json({ error: "Agendamento não encontrado." }, { status: 404 }));
      const customer = db.customers.find((item) => item.id === appointment.customer_id && item.tenant_id === tenant.id);
      if (!customer) return securityHeaders(NextResponse.json({ error: "Cliente não encontrado." }, { status: 404 }));
      customer.consent_messages = false;
      return securityHeaders(NextResponse.json({ success: true, message: "As mensagens pelo WhatsApp deste estabelecimento foram desativadas para este contato." }));
    }

    if (action === "cancel" && !settings.allow_customer_cancellation) {
      return securityHeaders(NextResponse.json({ error: "O cancelamento pelo cliente está desativado para este estabelecimento.", code: "CUSTOMER_CANCELLATION_DISABLED" }, { status: 403 }));
    }
    if (action === "reschedule" && !settings.allow_customer_reschedule) {
      return securityHeaders(NextResponse.json({ error: "O reagendamento pelo cliente está desativado para este estabelecimento.", code: "CUSTOMER_RESCHEDULE_DISABLED" }, { status: 403 }));
    }

    if (action === "cancel") {
      const result = await BookingEngine.cancelAppointment(tenant.id, token, reason);
      if (!result.success) return securityHeaders(NextResponse.json({ error: result.errorMessage, code: result.errorCode }, { status: result.errorCode === "INVALID_DATA" ? 404 : 409 }));
      return securityHeaders(NextResponse.json({ success: true, message: "Agendamento cancelado com sucesso.", appointment: result.data }));
    }

    // O cliente final pode escolher outro horário, mas não pode alterar
    // serviço/profissional e potencialmente mudar preço/duração pelo token.
    const result = await BookingEngine.rescheduleAtomic({
      tenantId: tenant.id,
      cancelToken: token,
      newStartAt: startAt!,
    });
    if (!result.success || !result.data) {
      const status = result.errorCode === "SLOT_TAKEN" || result.errorCode === "TIME_OFF" ? 409 : result.errorCode === "INVALID_DATA" || result.errorCode === "OUTSIDE_SCHEDULE" ? 400 : 409;
      return securityHeaders(NextResponse.json({ error: result.errorMessage, code: result.errorCode }, { status }));
    }
    return securityHeaders(NextResponse.json({ success: true, message: "Agendamento reagendado com sucesso.", appointment: result.data }));
  } catch {
    return securityHeaders(NextResponse.json({ error: "Não foi possível processar a solicitação." }, { status: 500 }));
  }
}
