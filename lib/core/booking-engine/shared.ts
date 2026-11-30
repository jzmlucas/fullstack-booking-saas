import { getAccessState } from "@/lib/billing-access";
import { resolveProfessionalId, resolveServiceId } from "@/lib/database-id-resolver";
import { db, pool } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { sendNotification } from "@/lib/notifications";
import {
  getLocalParts,
  getWeekdayFromDateString,
  isAppointmentInsideSchedule,
  isSlotAligned,
  scheduleFor,
  validateScheduleWindow,
} from "@/lib/schedule";
import { effectiveSettings } from "@/lib/tenant-settings";
import { Appointment, Customer } from "@/lib/types";
import { normalizePhoneE164, normalizeWhatsAppPhone } from "@/lib/utils";
import { enqueueWhatsApp, insertWhatsAppResponseOutbox } from "@/lib/whatsapp-jobs";
import { randomBytes } from "node:crypto";
import { reserveClubCreditForBookingTx } from "@/lib/club-booking-reservation";
import { recordCustomerMessageConsent } from "@/lib/customer-message-consent";

export interface HoldRequest {
  tenantId: string;
  professionalId: string;
  serviceId: string;
  startAt: string;
  serviceVersion: number;
  holdActorId?: string;
}

export interface ConfirmRequest {
  tenantId: string;
  holdId: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  consentMessages: boolean;
  reminderEnabled?: boolean;
  reminderOffsetMinutes?: 30 | 60 | 120 | 1440;
  idempotencyKey?: string;
  /** Server-authorized entitlement only; NEVER forward raw public request values. */
  clubEntitlement?: {
    subscriptionId: string;
    benefitId: string;
    verifiedCustomerId: string;
  };
}

export interface RescheduleRequest {
  tenantId: string;
  cancelToken?: string;
  appointmentId?: string;
  newProfessionalId?: string;
  newServiceId?: string;
  newStartAt: string;
  serviceVersion?: number;
  /** Owner/reception initiated changes do not depend on public customer settings. */
  initiatedByStaff?: boolean;
}

export interface ManualBookingRequest {
  tenantId: string;
  professionalId: string;
  serviceId: string;
  startAt: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  notes?: string;
  idempotencyKey?: string;
}

export type BookingResultCode =
  | "SLOT_TAKEN"
  | "VERSION_MISMATCH"
  | "HOLD_EXPIRED"
  | "IDEMPOTENT_REPLAY"
  | "INVALID_DATA"
  | "OUTSIDE_SCHEDULE"
  | "TIME_OFF"
  | "HOLD_LIMIT_REACHED"
  | "HOLD_CAPACITY_REACHED"
  | "TENANT_UNAVAILABLE"
  | "DB_ERROR";

export interface BookingResult<T = Appointment> {
  success: boolean;
  data?: T;
  errorCode?: BookingResultCode;
  errorMessage?: string;
}

export const HOLD_MINUTES = 5;

export function maxActiveHoldsPerProfessionalDay() {
  const configured = Number(process.env.MAX_ACTIVE_HOLDS_PER_PROFESSIONAL_DAY || 3);
  return Number.isInteger(configured) && configured >= 1 && configured <= 20 ? configured : 3;
}

export function parseUtcIso(value: string): Date | null {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)
  ) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function newCancelToken(): string {
  return randomBytes(32).toString("hex");
}

export function newIdempotencyKey(): string {
  return `manual-${randomBytes(24).toString("hex")}`;
}

export async function lockProfessionals(client: any, tenantId: string, professionalIds: string[]) {
  const uniqueIds = [...new Set(professionalIds.filter(Boolean))].sort();
  for (const professionalId of uniqueIds) {
    await client.query(
      `SELECT pg_advisory_xact_lock(
         hashtextextended($1::text, 0)
       )`,
      [`booking:${tenantId}:${professionalId}`]
    );
  }
}

export async function getTenantConfig(client: any, tenantId: string) {
  const { rows } = await client.query(
    `SELECT t.id, t.slug, t.name, t.timezone, t.subscription_status, t.trial_ends_at,
            t.asaas_subscription_id, t.paid_until, t.promotional_access_until, t.past_due_since, t.current_period_end,
            t.slot_step_minutes, t.min_lead_hours, t.max_lead_days, t.plan,
            ts.online_booking_enabled, ts.show_prices_publicly, ts.show_professional_bios,
            ts.allow_customer_cancellation, ts.allow_customer_reschedule,
            ts.collect_customer_email, ts.require_customer_email,
            ts.whatsapp_reminders_enabled, ts.whatsapp_reengagement_enabled, ts.reminder_hours AS settings_reminder_hours,
            EXISTS(SELECT 1 FROM services s WHERE s.tenant_id=t.id AND s.is_active) AS has_service,
            EXISTS(SELECT 1 FROM professionals p WHERE p.tenant_id=t.id AND p.is_active) AS has_professional,
            EXISTS(SELECT 1 FROM tenant_business_hours h WHERE h.tenant_id=t.id AND h.is_open) AS has_hours
       FROM tenants t
       LEFT JOIN tenant_settings ts ON ts.tenant_id = t.id
      WHERE t.id = $1
      FOR SHARE OF t`,
    [tenantId]
  );
  return rows[0];
}

export function buildDateString(date: Date, timeZone: string) {
  const local = getLocalParts(date, timeZone);
  return {
    dateString: `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`,
    dayOfWeek: getWeekdayFromDateString(
      `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`
    )!,
  };
}

export async function loadEffectiveSchedule(
  client: any,
  tenantId: string,
  professional: any,
  dayOfWeek: number
) {
  if (professional.has_custom_schedule) {
    const { rows } = await client.query(
      `SELECT is_working, start_time::text, end_time::text,
              break_start_time::text, break_end_time::text
         FROM availability_rules
        WHERE tenant_id = $1 AND professional_id = $2 AND day_of_week = $3`,
      [tenantId, professional.id, dayOfWeek]
    );
    const rule = rows[0];
    return rule
      ? {
          isWorking: rule.is_working !== false,
          startTime: rule.start_time?.slice(0, 5),
          endTime: rule.end_time?.slice(0, 5),
          breakStartTime: rule.break_start_time?.slice(0, 5) || undefined,
          breakEndTime: rule.break_end_time?.slice(0, 5) || undefined,
        }
      : { isWorking: false };
  }

  const { rows } = await client.query(
    `SELECT is_open, open_time::text, close_time::text,
            break_start_time::text, break_end_time::text
       FROM tenant_business_hours
      WHERE tenant_id = $1 AND day_of_week = $2`,
    [tenantId, dayOfWeek]
  );
  const hour = rows[0];
  return hour
    ? {
        isWorking: hour.is_open === true,
        startTime: hour.open_time?.slice(0, 5),
        endTime: hour.close_time?.slice(0, 5),
        breakStartTime: hour.break_start_time?.slice(0, 5) || undefined,
        breakEndTime: hour.break_end_time?.slice(0, 5) || undefined,
      }
    : { isWorking: false };
}

export async function validateTargetSlot(
  client: any,
  params: {
    tenantId: string;
    professional: any;
    service: any;
    startDate: Date;
    totalMinutes: number;
    enforceLeadWindow: boolean;
  }
): Promise<{ ok: true; endDate: Date } | { ok: false; code: BookingResultCode; message: string }> {
  const { tenantId, professional, service, startDate, totalMinutes, enforceLeadWindow } = params;
  const tenant = await getTenantConfig(client, tenantId);

  if (!tenant) {
    return { ok: false, code: "INVALID_DATA", message: "Estabelecimento não encontrado." };
  }

  const settings = effectiveSettings(tenant.plan, {
    tenant_id: tenantId,
    online_booking_enabled: tenant.online_booking_enabled,
    show_prices_publicly: tenant.show_prices_publicly,
    show_professional_bios: tenant.show_professional_bios,
    allow_customer_cancellation: tenant.allow_customer_cancellation,
    allow_customer_reschedule: tenant.allow_customer_reschedule,
    collect_customer_email: tenant.collect_customer_email,
    require_customer_email: tenant.require_customer_email,
    whatsapp_reminders_enabled: tenant.whatsapp_reminders_enabled,
    whatsapp_reengagement_enabled: tenant.whatsapp_reengagement_enabled,
    reminder_hours: tenant.settings_reminder_hours,
  });

  if (!settings.online_booking_enabled) {
    return { ok: false, code: "TENANT_UNAVAILABLE", message: "O agendamento online está desativado por este estabelecimento." };
  }

  if (!tenant.has_service || !tenant.has_professional || !tenant.has_hours) {
    return { ok: false, code: "TENANT_UNAVAILABLE", message: "Este estabelecimento ainda não concluiu a configuração da agenda." };
  }

  if (!getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo").canBook) {
    return {
      ok: false,
      code: "TENANT_UNAVAILABLE",
      message: "Este estabelecimento não está disponível para novos agendamentos.",
    };
  }

  const { dateString, dayOfWeek } = buildDateString(startDate, tenant.timezone);
  const schedule = await loadEffectiveSchedule(client, tenantId, professional, dayOfWeek);
  const scheduleError = validateScheduleWindow(schedule);

  const endDate = new Date(startDate.getTime() + totalMinutes * 60000);

  if (
    scheduleError ||
    !schedule.isWorking ||
    !isSlotAligned(
      startDate,
      dateString,
      {
        id: tenantId,
        timezone: tenant.timezone,
        slot_step_minutes: Number(tenant.slot_step_minutes || 30),
      } as any,
      schedule
    ) ||
    !isAppointmentInsideSchedule(
      startDate,
      endDate,
      dateString,
      {
        id: tenantId,
        timezone: tenant.timezone,
        slot_step_minutes: Number(tenant.slot_step_minutes || 30),
      } as any,
      schedule
    )
  ) {
    return {
      ok: false,
      code: "OUTSIDE_SCHEDULE",
      message: "Este horário está fora do expediente disponível ou durante o horário de almoço.",
    };
  }

  const { rows: timeOffRows } = await client.query(
    `SELECT id
       FROM time_off
      WHERE tenant_id = $1
        AND professional_id = $2
        AND start_at < $4::timestamptz
        AND end_at > $3::timestamptz
      LIMIT 1`,
    [tenantId, professional.id, startDate.toISOString(), endDate.toISOString()]
  );

  if (timeOffRows[0]) {
    return {
      ok: false,
      code: "TIME_OFF",
      message: "Este profissional está indisponível nesse horário.",
    };
  }

  if (startDate < new Date()) {
    return {
      ok: false,
      code: "INVALID_DATA",
      message: "Data e horário não podem estar no passado.",
    };
  }

  if (enforceLeadWindow) {
    const earliestAllowed = new Date(
      Date.now() + Number(tenant.min_lead_hours || 0) * 60 * 60 * 1000
    );
    const latestAllowed = new Date(
      Date.now() + Number(tenant.max_lead_days || 60) * 24 * 60 * 60 * 1000
    );

    if (startDate < earliestAllowed || startDate > latestAllowed) {
      return {
        ok: false,
        code: "INVALID_DATA",
        message: "Este horário não está dentro da janela permitida para agendamento.",
      };
    }
  }

  return { ok: true, endDate };
}

export async function findActiveConflict(
  client: any,
  tenantId: string,
  professionalId: string,
  startDate: Date,
  endDate: Date,
  excludeId?: string
) {
  const { rows } = await client.query(
    `SELECT id
       FROM appointments
      WHERE tenant_id = $1
        AND professional_id = $2
        AND status IN ('hold', 'confirmed')
        AND (status <> 'hold' OR hold_expires_at > NOW())
        AND id <> COALESCE($5::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND tstzrange(start_at, end_at, '[)') && tstzrange($3::timestamptz, $4::timestamptz, '[)')
      LIMIT 1`,
    [tenantId, professionalId, startDate.toISOString(), endDate.toISOString(), excludeId || null]
  );
  return rows[0];
}

