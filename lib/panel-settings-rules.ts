import { validateScheduleWindow } from "@/lib/schedule";
import type { TenantBusinessHour } from "@/lib/types";
import type { getTenantSettings } from "@/lib/tenant-settings";

export const GENERAL_TENANT_SETTING_KEYS = [
  "online_booking_enabled",
  "show_prices_publicly",
  "show_professional_bios",
  "allow_customer_cancellation",
  "allow_customer_reschedule",
  "collect_customer_email",
  "require_customer_email",
  "google_review_prompt_enabled",
] as const;

type GeneralTenantSettingKey = (typeof GENERAL_TENANT_SETTING_KEYS)[number];

export type GeneralTenantSettings = Pick<
  Awaited<ReturnType<typeof getTenantSettings>>,
  GeneralTenantSettingKey | "google_review_url"
>;

const DAY_NAMES = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

export function validateBusinessHours(businessHours: TenantBusinessHour[]) {
  if (businessHours.length > 7) return "Envie no máximo um horário para cada dia da semana.";

  const seenDays = new Set<number>();
  for (const hour of businessHours) {
    if (!Number.isInteger(hour.day_of_week) || hour.day_of_week < 0 || hour.day_of_week > 6) {
      return "Dia da semana inválido.";
    }
    if (seenDays.has(hour.day_of_week)) return "Há dias da semana duplicados.";
    seenDays.add(hour.day_of_week);

    const validationError = validateScheduleWindow({
      isWorking: hour.is_open,
      startTime: hour.open_time,
      endTime: hour.close_time,
      breakStartTime: hour.break_start_time || null,
      breakEndTime: hour.break_end_time || null,
    });
    if (validationError) return `${DAY_NAMES[hour.day_of_week]}: ${validationError}`;
  }
  return null;
}

export function publicSettings(
  settings: Awaited<ReturnType<typeof getTenantSettings>>
): GeneralTenantSettings {
  return {
    online_booking_enabled: settings.online_booking_enabled,
    show_prices_publicly: settings.show_prices_publicly,
    show_professional_bios: settings.show_professional_bios,
    allow_customer_cancellation: settings.allow_customer_cancellation,
    allow_customer_reschedule: settings.allow_customer_reschedule,
    collect_customer_email: settings.collect_customer_email,
    require_customer_email: settings.require_customer_email,
    google_review_prompt_enabled: settings.google_review_prompt_enabled,
    google_review_url: settings.google_review_url || "",
  };
}

/** Keep this allowlist as the boundary between general settings and WhatsApp settings. */
export function extractGeneralTenantSettings(
  source: Partial<GeneralTenantSettings> | null | undefined,
  currentSettings: Awaited<ReturnType<typeof getTenantSettings>>
): GeneralTenantSettings {
  return {
    online_booking_enabled: source?.online_booking_enabled ?? currentSettings.online_booking_enabled,
    show_prices_publicly: source?.show_prices_publicly ?? currentSettings.show_prices_publicly,
    show_professional_bios: source?.show_professional_bios ?? currentSettings.show_professional_bios,
    allow_customer_cancellation: source?.allow_customer_cancellation ?? currentSettings.allow_customer_cancellation,
    allow_customer_reschedule: source?.allow_customer_reschedule ?? currentSettings.allow_customer_reschedule,
    collect_customer_email: source?.collect_customer_email ?? currentSettings.collect_customer_email,
    require_customer_email: source?.require_customer_email ?? currentSettings.require_customer_email,
    google_review_prompt_enabled: source?.google_review_prompt_enabled ?? currentSettings.google_review_prompt_enabled,
    google_review_url: source?.google_review_url ?? currentSettings.google_review_url ?? "",
  };
}
