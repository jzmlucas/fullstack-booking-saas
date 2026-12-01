import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import { pool } from "@/lib/db";
import { BookingEngine } from "@/lib/core/booking-engine";
import { calculateAvailableSlots } from "@/lib/slot-engine";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("catalog"), tenantId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("appointments"), tenantId: z.string().uuid(), contact: z.string().min(10).max(20) }).strict(),
  z.object({ action: z.literal("slots"), tenantId: z.string().uuid(), serviceId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), professionalId: z.string().uuid().optional() }).strict(),
  z.object({ action: z.literal("next_available"), tenantId: z.string().uuid(), serviceId: z.string().uuid(), fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), professionalId: z.string().uuid().optional() }).strict(),
  z.object({ action: z.literal("book"), tenantId: z.string().uuid(), contact: z.string().min(10).max(20), customerName: z.string().trim().min(2).max(120), serviceId: z.string().uuid(), professionalId: z.string().uuid(), startAt: z.string().datetime({ offset: true }) }).strict(),
  z.object({ action: z.literal("cancel"), tenantId: z.string().uuid(), contact: z.string().min(10).max(20), appointmentId: z.string().uuid() }).strict(),
  z.object({ action: z.literal("reschedule"), tenantId: z.string().uuid(), contact: z.string().min(10).max(20), appointmentId: z.string().uuid(), startAt: z.string().datetime({ offset: true }) }).strict(),
]);

function addIsoDays(dateString: string, days: number): string {
  const [y, m, d] = dateString.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function todayInTimezone(timezoneName: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezoneName || "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function authorize(request: NextRequest) {
  const expected = process.env.CHATBOT_INTERNAL_TOKEN || "";
  const got = request.headers.get("x-chatbot-token") || "";
  return expected.length >= 32 && got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

function digits(value: string) { return value.replace(/\D/g, ""); }

async function findCustomerPhone(tenantId: string, contact: string) {
  const normalized = digits(contact);
  const local = normalized.startsWith("55") ? normalized.slice(2) : normalized;
  const result = await pool!.query(`SELECT id,name FROM customers WHERE tenant_id=$1
    AND regexp_replace(phone,'[^0-9]','','g') IN ($2,$3) LIMIT 2`, [tenantId, normalized, local]);
  return result.rows.length === 1 ? result.rows[0] : null;
}

export async function POST(request: NextRequest) {
  if (!authorize(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!pool) return NextResponse.json({ error: "Service unavailable" }, { status: 503 });
  const parsed = ActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  const action = parsed.data;
  const enabled = await pool.query(`SELECT c.enabled,COALESCE(t.is_demo,false) AS is_demo FROM chatbot_settings c JOIN tenants t ON t.id=c.tenant_id WHERE c.tenant_id=$1`, [action.tenantId]);
  if (enabled.rows[0]?.is_demo || enabled.rows[0]?.enabled !== true) return NextResponse.json({ error: "Chatbot disabled" }, { status: 403 });

  if (action.action === "catalog") {
    const [tenantInfo, services, professionals, professionalServices, hours, policy] = await Promise.all([
      pool.query(`SELECT name,description,timezone,address_street,address_number,address_complement,address_neighborhood,address_city,address_state,contact_phone FROM tenants WHERE id=$1`, [action.tenantId]),
      pool.query(`SELECT id,name,description,duration_minutes,price_cents,version FROM services WHERE tenant_id=$1 AND is_active=true ORDER BY name`, [action.tenantId]),
      pool.query(`SELECT id,name,bio FROM professionals WHERE tenant_id=$1 AND is_active=true ORDER BY name`, [action.tenantId]),
      pool.query(`SELECT ps.service_id,ps.professional_id,p.name AS professional_name,
        COALESCE(ps.custom_duration_minutes,s.duration_minutes) AS effective_duration_minutes,
        COALESCE(ps.custom_price_cents,s.price_cents) AS effective_price_cents
        FROM professional_services ps
        JOIN services s ON s.tenant_id=ps.tenant_id AND s.id=ps.service_id AND s.is_active=true
        JOIN professionals p ON p.tenant_id=ps.tenant_id AND p.id=ps.professional_id AND p.is_active=true
        WHERE ps.tenant_id=$1 ORDER BY p.name`, [action.tenantId]),
      pool.query(`SELECT day_of_week,is_open,open_time::text,close_time::text,break_start_time::text,break_end_time::text FROM tenant_business_hours WHERE tenant_id=$1 ORDER BY day_of_week`, [action.tenantId]),
      pool.query(`SELECT online_booking_enabled,allow_customer_cancellation,allow_customer_reschedule FROM tenant_settings WHERE tenant_id=$1`, [action.tenantId]),
    ]);
    return NextResponse.json({
      establishment: tenantInfo.rows[0] || null,
      policies: policy.rows[0] || { online_booking_enabled: true, allow_customer_cancellation: true, allow_customer_reschedule: true },
      services: services.rows,
      professionals: professionals.rows,
      professionalServices: professionalServices.rows,
      businessHours: hours.rows,
    });
  }
  if (action.action === "appointments") {
    const [customer, policy] = await Promise.all([
      findCustomerPhone(action.tenantId, action.contact),
      pool.query(`SELECT allow_customer_cancellation,allow_customer_reschedule FROM tenant_settings WHERE tenant_id=$1`, [action.tenantId]),
    ]);
    const policies = {
      allowCancellation: policy.rows[0]?.allow_customer_cancellation === true,
      allowReschedule: policy.rows[0]?.allow_customer_reschedule === true,
    };
    if (!customer) return NextResponse.json({ appointments: [], identityMatched: false, customerName: null, policies });
    const result = await pool.query(`SELECT a.id,a.service_id,a.professional_id,a.start_at,a.end_at,a.service_name,a.status,p.name AS professional_name
      FROM appointments a JOIN professionals p ON p.tenant_id=a.tenant_id AND p.id=a.professional_id
      WHERE a.tenant_id=$1 AND a.customer_id=$2 AND a.status='confirmed' AND a.start_at>NOW()
      ORDER BY a.start_at LIMIT 20`, [action.tenantId, customer.id]);
    return NextResponse.json({ appointments: result.rows, identityMatched: true, customerName: customer.name || null, policies });
  }
  if (action.action === "slots") {
    const slots = await calculateAvailableSlots({ tenantId: action.tenantId, serviceId: action.serviceId, professionalId: action.professionalId, dateString: action.date });
    return NextResponse.json({ slots: slots.slice(0, 20).map((slot: any) => ({ professionalId: slot.professionalId, professionalName: slot.professionalName, startAt: slot.startAt })) });
  }
  if (action.action === "next_available") {
    const tenantResult = await pool.query(`SELECT timezone,max_lead_days FROM tenants WHERE id=$1`, [action.tenantId]);
    const tenant = tenantResult.rows[0];
    if (!tenant) return NextResponse.json({ error: "TENANT_NOT_FOUND" }, { status: 404 });
    const startDate = action.fromDate || todayInTimezone(tenant.timezone || "America/Sao_Paulo");
    const maxDays = Math.min(30, Math.max(1, Number(tenant.max_lead_days || 30)));
    for (let offset = 0; offset <= maxDays; offset++) {
      const date = addIsoDays(startDate, offset);
      const slots = await calculateAvailableSlots({
        tenantId: action.tenantId,
        serviceId: action.serviceId,
        professionalId: action.professionalId,
        dateString: date,
      });
      if (slots.length > 0) {
        return NextResponse.json({
          date,
          slots: slots.slice(0, 20).map((slot: any) => ({
            professionalId: slot.professionalId,
            professionalName: slot.professionalName,
            startAt: slot.startAt,
          })),
        });
      }
    }
    return NextResponse.json({ date: null, slots: [] });
  }
  const customer = await findCustomerPhone(action.tenantId, action.contact);
  if (action.action !== "book" && !customer) return NextResponse.json({ error: "CLIENT_IDENTITY_NOT_FOUND" }, { status: 403 });
  if (action.action === "book") {
    const service = await pool.query(`SELECT version FROM services WHERE tenant_id=$1 AND id=$2 AND is_active=true`, [action.tenantId, action.serviceId]);
    if (!service.rows[0]) return NextResponse.json({ error: "SERVICE_NOT_FOUND" }, { status: 404 });
    const requestedStart = new Date(action.startAt).toISOString();
    const tenantResult = await pool.query(`SELECT timezone FROM tenants WHERE id=$1`, [action.tenantId]);
    if (!tenantResult.rows[0]) return NextResponse.json({ error: "TENANT_NOT_FOUND" }, { status: 404 });
    const requestedDay = new Intl.DateTimeFormat("en-CA", { timeZone: tenantResult.rows[0].timezone || "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(requestedStart));
    const available = await calculateAvailableSlots({ tenantId: action.tenantId, serviceId: action.serviceId, professionalId: action.professionalId, dateString: requestedDay });
    if (!available.some((slot: any) => slot.professionalId === action.professionalId && new Date(slot.startAt).toISOString() === requestedStart)) {
      return NextResponse.json({ error: "SLOT_UNAVAILABLE" }, { status: 409 });
    }
    const hold = await BookingEngine.createHold({ tenantId: action.tenantId, professionalId: action.professionalId, serviceId: action.serviceId, startAt: requestedStart, serviceVersion: Number(service.rows[0].version) });
    if (!hold.success || !hold.data) return NextResponse.json({ error: hold.errorMessage || "SLOT_UNAVAILABLE", code: hold.errorCode }, { status: 409 });
    const result = await BookingEngine.confirmBooking({ tenantId: action.tenantId, holdId: hold.data.id, customerName: action.customerName, customerPhone: action.contact, consentMessages: false, idempotencyKey: `chatbot-${hold.data.id}` });
    if (!result.success || !result.data) {
      await BookingEngine.releaseHold(action.tenantId, hold.data.id, hold.data.hold_actor_id || "chatbot");
      return NextResponse.json({ error: result.errorMessage || "BOOKING_FAILED", code: result.errorCode }, { status: 409 });
    }
    return NextResponse.json({ success: true, appointment: { id: result.data.id, start_at: result.data.start_at, service_name: result.data.service_name, professional_name: result.data.professional_name } });
  }
  const appointment = await pool.query(`SELECT a.cancel_token FROM appointments a WHERE a.tenant_id=$1 AND a.id=$2 AND a.customer_id=$3 AND a.status='confirmed' AND a.start_at>NOW() LIMIT 1`, [action.tenantId, action.appointmentId, customer.id]);
  const token = appointment.rows[0]?.cancel_token;
  if (!token) return NextResponse.json({ error: "APPOINTMENT_NOT_FOUND" }, { status: 404 });
  const policy = await pool.query(`SELECT allow_customer_cancellation,allow_customer_reschedule FROM tenant_settings WHERE tenant_id=$1`, [action.tenantId]);
  if (action.action === "cancel" && policy.rows[0]?.allow_customer_cancellation !== true) {
    return NextResponse.json({ error: "CANCELLATION_DISABLED" }, { status: 403 });
  }
  if (action.action === "reschedule" && policy.rows[0]?.allow_customer_reschedule !== true) {
    return NextResponse.json({ error: "RESCHEDULE_DISABLED" }, { status: 403 });
  }
  if (action.action === "cancel") {
    const result = await BookingEngine.cancelAppointment(action.tenantId, token, "Solicitado pelo cliente via atendente WhatsApp");
    return result.success ? NextResponse.json({ success: true, message: "Agendamento cancelado." }) : NextResponse.json({ error: result.errorMessage || "CANCELLATION_FAILED", code: result.errorCode }, { status: 409 });
  }
  const result = await BookingEngine.rescheduleAtomic({ tenantId: action.tenantId, cancelToken: token, newStartAt: new Date(action.startAt).toISOString() });
  return result.success ? NextResponse.json({ success: true, appointment: { id: result.data?.id, start_at: result.data?.start_at, service_name: result.data?.service_name } }) : NextResponse.json({ error: result.errorMessage || "RESCHEDULE_FAILED", code: result.errorCode }, { status: 409 });
}
