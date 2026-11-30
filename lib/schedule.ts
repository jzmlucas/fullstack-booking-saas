import { AvailabilityRule, Professional, Tenant, TenantBusinessHour } from "./types";

export interface ScheduleWindow {
  isWorking: boolean;
  startTime?: string;
  endTime?: string;
  breakStartTime?: string;
  breakEndTime?: string;
}

export interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}

// Aceita HH:MM e HH:MM:SS (PostgreSQL time::text costuma devolver segundos)
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/;

export function timeToMinutes(value?: string | null): number | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  const match = trimmed.match(TIME_RE);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function validateScheduleWindow(window: {
  isWorking?: boolean;
  startTime?: string;
  endTime?: string;
  breakStartTime?: string | null;
  breakEndTime?: string | null;
}): string | null {
  if (window.isWorking === false) return null;

  const start = timeToMinutes(window.startTime);
  const end = timeToMinutes(window.endTime);

  if (start === null || end === null) return "Informe horários de início e término válidos.";
  if (start >= end) return "O horário de início deve ser anterior ao horário de término.";

  const hasBreakStart = Boolean(window.breakStartTime);
  const hasBreakEnd = Boolean(window.breakEndTime);

  if (hasBreakStart !== hasBreakEnd) {
    return "Informe início e término do almoço ou deixe os dois campos vazios.";
  }

  if (hasBreakStart && hasBreakEnd) {
    const breakStart = timeToMinutes(window.breakStartTime);
    const breakEnd = timeToMinutes(window.breakEndTime);

    if (breakStart === null || breakEnd === null) return "Horário de almoço inválido.";
    if (breakStart >= breakEnd) return "O início do almoço deve ser anterior ao término.";
    if (breakStart < start || breakEnd > end) {
      return "O horário de almoço deve estar dentro do expediente.";
    }
  }

  return null;
}

export function getWeekdayFromDateString(dateString: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) return null;

  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 12));
  if (Number.isNaN(date.getTime())) return null;

  // The weekday of a calendar date is timezone-independent.
  return date.getUTCDay();
}

function getDatePartsInTimezone(date: Date, timeZone: string): LocalDateTimeParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    weekday: new Date(
      Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), 12)
    ).getUTCDay(),
  };
}

/**
 * Converts a local wall-clock time of a tenant into an actual UTC Date.
 * This avoids treating "09:00" as UTC when the business is in America/Sao_Paulo.
 */
export function localDateTimeToUTC(
  dateString: string,
  timeString: string,
  timeZone: string
): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  const minutes = timeToMinutes(timeString);
  if (!match || minutes === null) return null;

  const [, y, m, d] = match;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;

  let guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  // Iterate because a timezone offset can change at DST boundaries.
  for (let i = 0; i < 3; i++) {
    const local = getDatePartsInTimezone(new Date(guess), timeZone);
    const asUTC = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute);
    const desiredAsUTC = Date.UTC(year, month - 1, day, hour, minute);
    const offset = asUTC - guess;
    const next = desiredAsUTC - offset;
    if (next === guess) break;
    guess = next;
  }

  return new Date(guess);
}

export function getLocalParts(date: Date, timeZone: string): LocalDateTimeParts {
  return getDatePartsInTimezone(date, timeZone);
}

export function formatLocalTime(date: Date, timeZone: string): string {
  const parts = getLocalParts(date, timeZone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

export function resolveSchedule(
  tenant: Tenant,
  professional: Professional,
  dayOfWeek: number,
  tenantHours: TenantBusinessHour | undefined,
  customRule: AvailabilityRule | undefined
): ScheduleWindow {
  if (professional.has_custom_schedule) {
    if (!customRule || customRule.is_working === false) return { isWorking: false };
    return {
      isWorking: true,
      startTime: customRule.start_time,
      endTime: customRule.end_time,
      breakStartTime: customRule.break_start_time || undefined,
      breakEndTime: customRule.break_end_time || undefined,
    };
  }

  if (!tenantHours || !tenantHours.is_open) return { isWorking: false };

  return {
    isWorking: true,
    startTime: tenantHours.open_time,
    endTime: tenantHours.close_time,
    breakStartTime: tenantHours.break_start_time || undefined,
    breakEndTime: tenantHours.break_end_time || undefined,
  };
}

export function isAppointmentInsideSchedule(
  startAt: Date,
  endAt: Date,
  dateString: string,
  tenant: Tenant,
  schedule: ScheduleWindow
): boolean {
  if (!schedule.isWorking || !schedule.startTime || !schedule.endTime) return false;

  const start = getLocalParts(startAt, tenant.timezone);
  const end = getLocalParts(endAt, tenant.timezone);
  const requestedWeekday = getWeekdayFromDateString(dateString);

  if (requestedWeekday === null) return false;

  const startMinutes = start.hour * 60 + start.minute;
  const endMinutes = end.hour * 60 + end.minute;
  const workStart = timeToMinutes(schedule.startTime)!;
  const workEnd = timeToMinutes(schedule.endTime)!;

  if (
    start.year !== end.year ||
    start.month !== end.month ||
    start.day !== end.day ||
    start.weekday !== requestedWeekday ||
    end.weekday !== requestedWeekday
  ) {
    return false;
  }

  if (startMinutes < workStart || endMinutes > workEnd || startMinutes >= endMinutes) {
    return false;
  }

  const breakStart = timeToMinutes(schedule.breakStartTime);
  const breakEnd = timeToMinutes(schedule.breakEndTime);

  if (breakStart !== null && breakEnd !== null) {
    if (startMinutes < breakEnd && endMinutes > breakStart) return false;
  }

  return true;
}

export function isSlotAligned(
  startAt: Date,
  dateString: string,
  tenant: Tenant,
  schedule: ScheduleWindow
): boolean {
  if (!schedule.isWorking || !schedule.startTime) return false;

  const local = getLocalParts(startAt, tenant.timezone);
  const requestedWeekday = getWeekdayFromDateString(dateString);
  const startMinutes = timeToMinutes(schedule.startTime);

  if (requestedWeekday === null || startMinutes === null) return false;
  if (local.weekday !== requestedWeekday) return false;

  const currentMinutes = local.hour * 60 + local.minute;
  const step = tenant.slot_step_minutes || 30;

  return (currentMinutes - startMinutes) % step === 0;
}

export function scheduleFor(
  tenant: Tenant,
  professional: Professional,
  dayOfWeek: number,
  businessHours: TenantBusinessHour[],
  availabilityRules: AvailabilityRule[]
): ScheduleWindow {
  const tenantHours = businessHours.find(
    (h) => h.tenant_id === tenant.id && h.day_of_week === dayOfWeek
  );
  const customRule = availabilityRules.find(
    (r) =>
      r.tenant_id === tenant.id &&
      r.professional_id === professional.id &&
      r.day_of_week === dayOfWeek
  );

  // O estabelecimento sempre é o limite físico do expediente.
  // Um profissional pode ter almoço/grade própria, mas nunca pode atender
  // enquanto o negócio estiver fechado. O almoço individual, quando existe,
  // substitui somente o almoço padrão da casa.
  if (!tenantHours || !tenantHours.is_open) return { isWorking: false };

  if (!professional.has_custom_schedule) {
    return resolveSchedule(tenant, professional, dayOfWeek, tenantHours, undefined);
  }

  if (!customRule || customRule.is_working === false) return { isWorking: false };

  const houseStart = timeToMinutes(tenantHours.open_time);
  const houseEnd = timeToMinutes(tenantHours.close_time);
  const customStart = timeToMinutes(customRule.start_time);
  const customEnd = timeToMinutes(customRule.end_time);

  if (houseStart === null || houseEnd === null || customStart === null || customEnd === null) {
    return { isWorking: false };
  }

  const effectiveStart = Math.max(houseStart, customStart);
  const effectiveEnd = Math.min(houseEnd, customEnd);
  if (effectiveStart >= effectiveEnd) return { isWorking: false };

  const effectiveBreakStart = timeToMinutes(customRule.break_start_time);
  const effectiveBreakEnd = timeToMinutes(customRule.break_end_time);

  return {
    isWorking: true,
    startTime: `${String(Math.floor(effectiveStart / 60)).padStart(2, "0")}:${String(effectiveStart % 60).padStart(2, "0")}`,
    endTime: `${String(Math.floor(effectiveEnd / 60)).padStart(2, "0")}:${String(effectiveEnd % 60).padStart(2, "0")}`,
    breakStartTime:
      effectiveBreakStart !== null && effectiveBreakEnd !== null
        ? customRule.break_start_time
        : undefined,
    breakEndTime:
      effectiveBreakStart !== null && effectiveBreakEnd !== null
        ? customRule.break_end_time
        : undefined,
  };
}
