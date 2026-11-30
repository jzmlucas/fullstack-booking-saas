import { db, pool } from "./db";
import { TenantPlan } from "./types";

export type TenantSettingKey =
  | "online_booking_enabled"
  | "show_prices_publicly"
  | "show_professional_bios"
  | "allow_customer_cancellation"
  | "allow_customer_reschedule"
  | "collect_customer_email"
  | "require_customer_email"
  | "whatsapp_reminders_enabled"
  | "whatsapp_reengagement_enabled"
  | "reminder_hours"
  | "reminder_window"
  | "post_service_message_enabled"
  | "google_review_prompt_enabled"
  | "post_service_delay_hours";

export type TenantSettings = {
  tenant_id: string;
  online_booking_enabled: boolean;
  show_prices_publicly: boolean;
  show_professional_bios: boolean;
  allow_customer_cancellation: boolean;
  allow_customer_reschedule: boolean;
  collect_customer_email: boolean;
  require_customer_email: boolean;
  whatsapp_reminders_enabled: boolean;
  whatsapp_reengagement_enabled: boolean;
  reminder_hours: 1 | 2;
  reminder_window: "SAME_DAY" | "DOUBLE_STEP";
  post_service_message_enabled: boolean;
  google_review_prompt_enabled: boolean;
  post_service_delay_hours: number;
  google_review_url: string | null;
  updated_at?: string;
  created_at?: string;
};

export const TENANT_SETTING_KEYS: TenantSettingKey[] = [
  "online_booking_enabled",
  "show_prices_publicly",
  "show_professional_bios",
  "allow_customer_cancellation",
  "allow_customer_reschedule",
  "collect_customer_email",
  "require_customer_email",
  "whatsapp_reminders_enabled",
  "whatsapp_reengagement_enabled",
  "reminder_hours",
  "reminder_window",
  "post_service_message_enabled",
  "google_review_prompt_enabled",
  "post_service_delay_hours",
];

export const DEFAULT_TENANT_SETTINGS: Omit<TenantSettings, "tenant_id"> = {
  online_booking_enabled: true,
  show_prices_publicly: true,
  show_professional_bios: true,
  allow_customer_cancellation: true,
  allow_customer_reschedule: true,
  collect_customer_email: false,
  require_customer_email: false,
  whatsapp_reminders_enabled: true,
  whatsapp_reengagement_enabled: false,
  reminder_hours: 2,
  reminder_window: "SAME_DAY",
  post_service_message_enabled: false,
  google_review_prompt_enabled: false,
  post_service_delay_hours: 24,
  google_review_url: null,
};

/**
 * Capacidades por plano.
 * A capacidade responde "o plano pode usar?".
 * O registro em tenant_settings responde "o estabelecimento ativou?".
 */
export const PLAN_SETTINGS_CAPABILITIES: Record<TenantPlan, Record<TenantSettingKey, boolean>> = {
  essencial: {
    online_booking_enabled: true,
    show_prices_publicly: true,
    show_professional_bios: true,
    allow_customer_cancellation: true,
    allow_customer_reschedule: true,
    collect_customer_email: true,
    require_customer_email: true,
    whatsapp_reminders_enabled: true,
    whatsapp_reengagement_enabled: true,
    reminder_hours: true,
    reminder_window: true,
    post_service_message_enabled: true,
    google_review_prompt_enabled: true,
    post_service_delay_hours: true,
  },
  profissional: {
    online_booking_enabled: true,
    show_prices_publicly: true,
    show_professional_bios: true,
    allow_customer_cancellation: true,
    allow_customer_reschedule: true,
    collect_customer_email: true,
    require_customer_email: true,
    whatsapp_reminders_enabled: true,
    whatsapp_reengagement_enabled: true,
    reminder_hours: true,
    reminder_window: true,
    post_service_message_enabled: true,
    google_review_prompt_enabled: true,
    post_service_delay_hours: true,
  },
  equipe: {
    online_booking_enabled: true,
    show_prices_publicly: true,
    show_professional_bios: true,
    allow_customer_cancellation: true,
    allow_customer_reschedule: true,
    collect_customer_email: true,
    require_customer_email: true,
    whatsapp_reminders_enabled: true,
    whatsapp_reengagement_enabled: true,
    reminder_hours: true,
    reminder_window: true,
    post_service_message_enabled: true,
    google_review_prompt_enabled: true,
    post_service_delay_hours: true,
  },
};

export function effectiveSettings(plan: TenantPlan, row?: Partial<TenantSettings> | null): TenantSettings {
  const caps = PLAN_SETTINGS_CAPABILITIES[plan];
  const merged = {
    tenant_id: row?.tenant_id || "",
    ...DEFAULT_TENANT_SETTINGS,
    ...(row || {}),
  } as TenantSettings;

  for (const key of TENANT_SETTING_KEYS) {
    if (!caps[key]) {
      const defaultValue = DEFAULT_TENANT_SETTINGS[key];
      merged[key] = (typeof defaultValue === "boolean" ? false : defaultValue) as never;
    }
  }

  // Exigir e-mail sempre implica coletá-lo. Nunca devolvemos uma combinação inválida.
  if (merged.require_customer_email) merged.collect_customer_email = true;

  merged.reminder_hours = Number(merged.reminder_hours) === 1 ? 1 : 2;
  merged.reminder_window = merged.reminder_window === "DOUBLE_STEP" ? "DOUBLE_STEP" : "SAME_DAY";
  merged.post_service_message_enabled = Boolean(merged.post_service_message_enabled);
  merged.google_review_prompt_enabled = Boolean(merged.google_review_prompt_enabled);
  const delayHours = Number(merged.post_service_delay_hours);
  merged.post_service_delay_hours = Number.isInteger(delayHours) && delayHours >= 1 && delayHours <= 168 ? delayHours : 24;
  return merged;
}

export function settingsCapabilities(plan: TenantPlan) {
  return PLAN_SETTINGS_CAPABILITIES[plan];
}

export async function getTenantSettings(tenantId: string, plan: TenantPlan): Promise<TenantSettings> {
  if (pool) {
    await pool.query(
      `INSERT INTO tenant_settings (tenant_id)
       VALUES ($1)
       ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId]
    );
    const { rows } = await pool.query(
      `SELECT tenant_id,
              online_booking_enabled,
              show_prices_publicly,
              show_professional_bios,
              allow_customer_cancellation,
              allow_customer_reschedule,
              collect_customer_email,
              require_customer_email,
              whatsapp_reminders_enabled,
              whatsapp_reengagement_enabled,
              reminder_hours,
              reminder_window,
              post_service_message_enabled,
              google_review_prompt_enabled,
              post_service_delay_hours,
              google_review_url,
              updated_at,
              created_at
         FROM tenant_settings
        WHERE tenant_id = $1
        LIMIT 1`,
      [tenantId]
    );
    return effectiveSettings(plan, rows[0]);
  }

  (db as any).tenantSettings = (db as any).tenantSettings || [];
  const existing = (db as any).tenantSettings.find((s: TenantSettings) => s.tenant_id === tenantId);
  if (existing) return effectiveSettings(plan, existing);

  const now = new Date().toISOString();
  const created = {
    tenant_id: tenantId,
    ...DEFAULT_TENANT_SETTINGS,
    created_at: now,
    updated_at: now,
  } satisfies TenantSettings;
  (db as any).tenantSettings.push(created);
  return effectiveSettings(plan, created);
}

export async function ensureTenantSettings(tenantId: string, plan: TenantPlan): Promise<TenantSettings> {
  return getTenantSettings(tenantId, plan);
}
