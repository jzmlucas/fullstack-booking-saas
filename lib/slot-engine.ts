import { db, pool } from "./db";
import { getAccessState } from "./billing-access";
import { Appointment, Professional, Service, TimeOff, TimeSlot, AvailabilityRule, TenantBusinessHour, Tenant } from "./types";
import { resolveProfessionalId, resolveServiceId } from "./database-id-resolver";
import {
  formatLocalTime,
  getWeekdayFromDateString,
  isSlotAligned,
  isAppointmentInsideSchedule,
  localDateTimeToUTC,
  scheduleFor,
  timeToMinutes,
} from "./schedule";

interface SlotCalculationParams {
  tenantId: string;
  serviceId: string;
  professionalId?: string | "any";
  dateString: string; // YYYY-MM-DD in tenant timezone
  durationOverride?: number;
}

interface SlotData {
  tenant: Tenant;
  service: Service;
  professionals: Professional[];
  businessHours: TenantBusinessHour[];
  availabilityRules: AvailabilityRule[];
  appointments: Appointment[];
  timeOffs: TimeOff[];
  professionalServiceOverrides: Map<string, { durationMinutes?: number; priceCents?: number }>;
}

export function cleanExpiredHolds() {
  const now = new Date();
  for (const app of db.appointments) {
    if (app.status === "hold" && app.hold_expires_at && new Date(app.hold_expires_at) <= now) {
      app.status = "expired";
      app.updated_at = now.toISOString();
    }
  }
}

function nextDateString(dateString: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function calculateSlotsFromData(
  params: SlotCalculationParams,
  data: SlotData
): TimeSlot[] {
  const {
    tenant,
    service,
    professionals,
    businessHours,
    availabilityRules,
    appointments,
    timeOffs,
    professionalServiceOverrides,
  } = data;
  const dayOfWeek = getWeekdayFromDateString(params.dateString);
  if (dayOfWeek === null) return [];

  const access = getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo");
  if (!access.canBook) return [];
  const now = new Date();
  const earliestAllowedTime = new Date(
    now.getTime() + (tenant.min_lead_hours || 0) * 60 * 60 * 1000
  );
  const latestAllowedTime = new Date(
    now.getTime() + (tenant.max_lead_days || 60) * 24 * 60 * 60 * 1000
  );
  const stepMinutes = tenant.slot_step_minutes || 30;
  const resultMap = new Map<string, TimeSlot>();

  for (const prof of professionals) {
    const override = professionalServiceOverrides.get(prof.id);
    const effectiveDuration =
      params.durationOverride || override?.durationMinutes || service.duration_minutes;
    const totalDuration =
      effectiveDuration +
      (service.buffer_before_minutes || 0) +
      (service.buffer_after_minutes || 0);

    const schedule = scheduleFor(
      tenant,
      prof,
      dayOfWeek,
      businessHours,
      availabilityRules
    );
    if (!schedule.isWorking || !schedule.startTime || !schedule.endTime) continue;

    const workStart = timeToMinutes(schedule.startTime);
    const workEnd = timeToMinutes(schedule.endTime);
    if (workStart === null || workEnd === null || workStart >= workEnd) continue;

    const activeAppointments = appointments.filter(
      (app) =>
        app.professional_id === prof.id &&
        (app.status === "confirmed" ||
          (app.status === "hold" &&
            !!app.hold_expires_at &&
            new Date(app.hold_expires_at) > now))
    );
    const professionalTimeOffs = timeOffs.filter((to) => to.professional_id === prof.id);

    for (
      let localStartMinutes = workStart;
      localStartMinutes + totalDuration <= workEnd;
      localStartMinutes += stepMinutes
    ) {
      const localTime = `${String(Math.floor(localStartMinutes / 60)).padStart(2, "0")}:${String(localStartMinutes % 60).padStart(2, "0")}`;
      const currentSlotStart = localDateTimeToUTC(params.dateString, localTime, tenant.timezone);
      if (!currentSlotStart) continue;

      const currentSlotEnd = new Date(currentSlotStart.getTime() + totalDuration * 60000);

      if (
        !isSlotAligned(currentSlotStart, params.dateString, tenant, schedule) ||
        !isAppointmentInsideSchedule(
          currentSlotStart,
          currentSlotEnd,
          params.dateString,
          tenant,
          schedule
        )
      ) continue;

      if (
        currentSlotStart < earliestAllowedTime ||
        currentSlotStart > latestAllowedTime
      ) continue;

      const overlapsAppointment = activeAppointments.some((app) => {
        const appStart = new Date(app.start_at);
        const appEnd = new Date(app.end_at);
        return currentSlotStart < appEnd && currentSlotEnd > appStart;
      });
      if (overlapsAppointment) continue;

      const overlapsTimeOff = professionalTimeOffs.some((to) => {
        const toStart = new Date(to.start_at);
        const toEnd = new Date(to.end_at);
        return currentSlotStart < toEnd && currentSlotEnd > toStart;
      });
      if (overlapsTimeOff) continue;

      const timeKey = formatLocalTime(currentSlotStart, tenant.timezone);
      if (!resultMap.has(timeKey)) {
        resultMap.set(timeKey, {
          time: timeKey,
          startAt: currentSlotStart.toISOString(),
          endAt: currentSlotEnd.toISOString(),
          professionalId: prof.id,
          professionalName: prof.name,
          available: true,
        });
      }
    }
  }

  return Array.from(resultMap.values()).sort((a, b) => a.time.localeCompare(b.time));
}

export async function calculateAvailableSlots(params: SlotCalculationParams): Promise<TimeSlot[]> {
  const dayOfWeek = getWeekdayFromDateString(params.dateString);
  if (dayOfWeek === null) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dateString)) return [];

  // Production path: slots are calculated from PostgreSQL so the public calendar
  // sees the same appointments/holds that the booking transaction sees.
  if (pool) {
    const client = await pool.connect();
    try {
      const { rows: tenantRows } = await client.query(
        `SELECT id, slug, name, description, logo_url, primary_color, theme_preset,
                timezone, plan, subscription_status, asaas_subscription_id,
                trial_ends_at, paid_until, promotional_access_until, past_due_since, current_period_end,
                slot_step_minutes, min_lead_hours, max_lead_days, created_at, updated_at
           FROM tenants
          WHERE id = $1`,
        [params.tenantId]
      );
      const tenant = tenantRows[0] as Tenant | undefined;
      if (!tenant) return [];

      const databaseServiceId = await resolveServiceId(params.tenantId, params.serviceId);
      if (!databaseServiceId) return [];

      const databaseProfessionalId = params.professionalId
        ? await resolveProfessionalId(params.tenantId, params.professionalId)
        : undefined;
      if (params.professionalId && databaseProfessionalId === null) return [];

      const { rows: serviceRows } = await client.query(
        `SELECT id, tenant_id, name, description, duration_minutes,
                buffer_before_minutes, buffer_after_minutes, price_cents,
                is_active, version, created_at, updated_at
           FROM services
          WHERE id = $1 AND tenant_id = $2 AND is_active = true`,
        [databaseServiceId, params.tenantId]
      );
      const service = serviceRows[0] as Service | undefined;
      if (!service) return [];

      const professionalParams: unknown[] = [params.tenantId, databaseServiceId];
      let professionalFilter = "";
      if (params.professionalId && params.professionalId !== "any") {
        professionalParams.push(databaseProfessionalId);
        professionalFilter = "AND p.id = $3";
      }

      const { rows: professionalRows } = await client.query(
        `SELECT p.id, p.tenant_id, p.name, p.avatar_url, p.bio, p.is_active,
                p.user_id, p.has_custom_schedule, p.created_at
           FROM professionals p
           JOIN professional_services ps
             ON ps.professional_id = p.id
            AND ps.tenant_id = p.tenant_id
          WHERE p.tenant_id = $1
            AND ps.service_id = $2
            AND p.is_active = true
            ${professionalFilter}`,
        professionalParams
      );
      const professionals = professionalRows as Professional[];
      if (!professionals.length) return [];

      const { rows: professionalServiceRows } = await client.query(
        `SELECT professional_id, custom_duration_minutes, custom_price_cents
           FROM professional_services
          WHERE tenant_id = $1 AND service_id = $2`,
        [params.tenantId, databaseServiceId]
      );
      const professionalServiceOverrides = new Map(
        professionalServiceRows.map((row) => [
          row.professional_id,
          {
            durationMinutes:
              row.custom_duration_minutes === null
                ? undefined
                : Number(row.custom_duration_minutes),
            priceCents:
              row.custom_price_cents === null
                ? undefined
                : Number(row.custom_price_cents),
          },
        ])
      );

      const { rows: businessHours } = await client.query(
        `SELECT id, tenant_id, day_of_week, is_open,
                to_char(open_time, 'HH24:MI') AS open_time,
                to_char(close_time, 'HH24:MI') AS close_time,
                to_char(break_start_time, 'HH24:MI') AS break_start_time,
                to_char(break_end_time, 'HH24:MI') AS break_end_time
           FROM tenant_business_hours
          WHERE tenant_id = $1`,
        [params.tenantId]
      );

      const { rows: availabilityRules } = await client.query(
        `SELECT id, tenant_id, professional_id, day_of_week, is_working,
                to_char(start_time, 'HH24:MI') AS start_time,
                to_char(end_time, 'HH24:MI') AS end_time,
                to_char(break_start_time, 'HH24:MI') AS break_start_time,
                to_char(break_end_time, 'HH24:MI') AS break_end_time
           FROM availability_rules
          WHERE tenant_id = $1`,
        [params.tenantId]
      );

      const nextDate = nextDateString(params.dateString);
      const dayStart = localDateTimeToUTC(params.dateString, "00:00", tenant.timezone);
      const nextDayStart = nextDate
        ? localDateTimeToUTC(nextDate, "00:00", tenant.timezone)
        : null;
      if (!dayStart || !nextDayStart) return [];

      const { rows: appointmentRows } = await client.query(
        `SELECT id, tenant_id, professional_id, service_id, customer_id,
                start_at, end_at, service_name, duration_minutes, price_cents,
                service_version, status, hold_expires_at, cancel_token,
                idempotency_key, notes, created_at, updated_at
           FROM appointments
          WHERE tenant_id = $1
            AND start_at < $3
            AND end_at > $2
            AND (
              status = 'confirmed'
              OR (status = 'hold' AND hold_expires_at > NOW())
            )`,
        [params.tenantId, dayStart.toISOString(), nextDayStart.toISOString()]
      );

      const { rows: timeOffRows } = await client.query(
        `SELECT id, tenant_id, professional_id, start_at, end_at, reason
           FROM time_off
          WHERE tenant_id = $1
            AND start_at < $3
            AND end_at > $2`,
        [params.tenantId, dayStart.toISOString(), nextDayStart.toISOString()]
      );

      return calculateSlotsFromData(params, {
        tenant,
        service,
        professionals,
        businessHours: businessHours as TenantBusinessHour[],
        availabilityRules: availabilityRules as AvailabilityRule[],
        appointments: appointmentRows as Appointment[],
        timeOffs: timeOffRows as TimeOff[],
        professionalServiceOverrides,
      });
    } finally {
      client.release();
    }
  }

  cleanExpiredHolds();

  const tenant = db.tenants.find((t) => t.id === params.tenantId);
  if (!tenant) return [];
  const service = db.services.find(
    (s) => s.id === params.serviceId && s.tenant_id === params.tenantId && s.is_active
  );
  if (!service) return [];

  let professionals: Professional[];
  if (params.professionalId && params.professionalId !== "any") {
    const professional = db.professionals.find(
      (p) => p.id === params.professionalId && p.tenant_id === params.tenantId && p.is_active
    );
    professionals = professional ? [professional] : [];
  } else {
    const linkedIds = db.professionalServices
      .filter((ps) => ps.tenant_id === params.tenantId && ps.service_id === params.serviceId)
      .map((ps) => ps.professional_id);
    professionals = db.professionals.filter(
      (p) => p.tenant_id === params.tenantId && p.is_active && linkedIds.includes(p.id)
    );
  }

  return calculateSlotsFromData(params, {
    tenant,
    service,
    professionals,
    businessHours: db.tenantBusinessHours,
    availabilityRules: db.availabilityRules,
    appointments: db.appointments,
    timeOffs: db.timeOffs,
    professionalServiceOverrides: new Map(
      db.professionalServices
        .filter(
          (ps) =>
            ps.tenant_id === params.tenantId &&
            ps.service_id === params.serviceId
        )
        .map((ps) => [
          ps.professional_id,
          {
            durationMinutes: ps.custom_duration_minutes,
            priceCents: ps.custom_price_cents,
          },
        ])
    ),
  });
}

export async function previewSlotImpact(params: {
  tenantId: string;
  serviceId: string;
  newDurationMinutes: number;
  dateString: string;
}) {
  const currentSlots = await calculateAvailableSlots({
    tenantId: params.tenantId,
    serviceId: params.serviceId,
    dateString: params.dateString,
  });

  const previewSlots = await calculateAvailableSlots({
    tenantId: params.tenantId,
    serviceId: params.serviceId,
    dateString: params.dateString,
    durationOverride: params.newDurationMinutes,
  });

  return {
    currentDurationSlotsCount: currentSlots.length,
    newDurationSlotsCount: previewSlots.length,
    previewSlots,
  };
}
