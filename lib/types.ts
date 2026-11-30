export type TenantPlan = 'essencial' | 'profissional' | 'equipe';
export type BillingCycle = 'monthly' | 'annual';
export type SubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'suspended' | 'canceled';

export type UserRole = 'owner' | 'reception' | 'staff';
export type AppointmentStatus = 'hold' | 'confirmed' | 'completed' | 'no_show' | 'cancelled' | 'expired';
export type NotificationChannel = 'whatsapp' | 'email';
export type NotificationStatus = 'queued' | 'sent' | 'failed';

export interface PlanConfig {
  id: TenantPlan;
  name: string;
  description: string;
  priceMonthly: number;
  maxProfessionals: number;
  monthlyWhatsAppQuota: number;
  features: string[];
}

// Fonte única dos planos. Preço, profissionais e cota de WhatsApp saem daqui;
// a tabela whatsapp_plans deve refletir os mesmos números (migration 061 atualiza as cotas).
export const PLAN_ORDER: TenantPlan[] = ['essencial', 'profissional', 'equipe'];
export const ANNUAL_DISCOUNT_PERCENT = 15;
export function annualPriceCents(plan: TenantPlan): number {
  const monthlyReais = PLAN_LIMITS[plan].priceMonthly;
  return Math.floor(monthlyReais * 12 * (100 - ANNUAL_DISCOUNT_PERCENT) / 100) * 100;
}
export function annualSavingsCents(plan: TenantPlan): number {
  return PLAN_LIMITS[plan].priceMonthly * 1200 - annualPriceCents(plan);
}

export const PLAN_LIMITS: Record<TenantPlan, PlanConfig> = {
  essencial: {
    id: 'essencial', name: 'Essencial', description: 'Coloque serviços e horários online e organize seus atendimentos em uma agenda própria.', priceMonthly: 29, maxProfessionals: 1, monthlyWhatsAppQuota: 300,
    features: ['Todos os recursos do sistema', 'Até 1 profissional', 'Agenda, automações e personalização completas', 'Crie até 1 clube de assinatura', 'Histórico e gestão de clientes no painel (sem exportação)', 'Pontos de divulgação QR/NFC ilimitados', '300 mensagens de WhatsApp por mês'],
  },
  profissional: {
    id: 'profissional', name: 'Profissional', description: 'Acompanhe o retorno dos clientes com identidade visual, automações e clubes de assinatura.', priceMonthly: 69, maxProfessionals: 5, monthlyWhatsAppQuota: 1250,
    features: ['Todos os recursos do sistema', 'Até 5 profissionais', 'Exportação do histórico de clientes e serviços', 'Pontos de divulgação QR/NFC ilimitados', 'Até 5 clubes de assinatura', '1.250 mensagens de WhatsApp por mês'],
  },
  equipe: {
    id: 'equipe', name: 'Equipe', description: 'Amplie a gestão da equipe e ofereça mais opções de clubes e automações de relacionamento.', priceMonthly: 139, maxProfessionals: 15, monthlyWhatsAppQuota: 3750,
    features: ['Todos os recursos do sistema', 'Até 15 profissionais', 'Exportação do histórico de clientes e serviços', 'Pontos de divulgação ilimitados com logo e personalização avançada', 'Até 20 clubes de assinatura', '3.750 mensagens de WhatsApp por mês'],
  },
};

export const PLAN_BRANDING_CAPABILITIES: Record<TenantPlan, {
  customLogo: boolean;
  customPublicName: boolean;
  themePresets: boolean;
  customSlug: boolean;
}> = {
  essencial: { customLogo: true, customPublicName: true, themePresets: true, customSlug: true },
  profissional: { customLogo: true, customPublicName: true, themePresets: true, customSlug: true },
  equipe: { customLogo: true, customPublicName: true, themePresets: true, customSlug: true },
};

export const ALLOWED_THEME_PRESETS = [
  "default-green",
  "ocean-blue",
  "gold-luxury",
  "rose-beauty",
  "purple-studio",
  "emerald-pro",
] as const;

export function isTenantPlan(value: unknown): value is TenantPlan {
  return typeof value === 'string' && (PLAN_ORDER as string[]).includes(value);
}

export interface TenantBusinessHour {
  id?: string;
  tenant_id: string;
  day_of_week: number; // 0=Sun, 1=Mon, ..., 6=Sat
  is_open: boolean;
  open_time: string; // "09:00"
  close_time: string; // "19:00"
  break_start_time?: string; // "12:00"
  break_end_time?: string; // "13:00"
}

export interface Tenant {
  id: string;
  slug: string;
  name: string;
  description?: string;
  logo_url?: string;
  public_display_name?: string;
  public_logo_updated_at?: string;
  public_cover_updated_at?: string | null;
  primary_color?: string; // e.g. '#71e587'
  theme_preset?: string; // e.g. 'default-green', 'ocean-blue', etc.
  timezone: string;
  plan: TenantPlan;
  subscription_status: SubscriptionStatus;
  asaas_customer_id?: string | null;
  contact_phone?: string | null;
  /** WhatsApp number explicitly configured for pairing and public contact. */
  whatsapp_phone?: string | null;
  address_postal_code?: string | null;
  address_street?: string | null;
  address_number?: string | null;
  address_complement?: string | null;
  address_neighborhood?: string | null;
  address_city?: string | null;
  address_state?: string | null;
  address_latitude?: number | null;
  address_longitude?: number | null;
  billing_cpf_cnpj?: string | null;
  asaas_subscription_id?: string | null;
  trial_ends_at?: string | null;
  paid_until?: string | null;
  promotional_access_until?: string | null;
  past_due_since?: string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  slot_step_minutes: 15 | 30;
  min_lead_hours: number;
  max_lead_days: number;
  created_at: string;
  updated_at: string;
}

export interface TenantMember {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  role: UserRole;
  created_at: string;
}

export interface Professional {
  id: string;
  tenant_id: string;
  name: string;
  avatar_url?: string;
  bio?: string | null;
  commission_rate?: number; // 0 a 100%
  is_active: boolean;
  user_id?: string;
  has_custom_schedule?: boolean; // if false, inherits tenant's business hours and default lunch break
  service_ids?: string[];
  created_at: string;
}

export interface Service {
  id: string;
  tenant_id: string;
  name: string;
  description?: string | null;
  duration_minutes: number;
  buffer_before_minutes: number;
  buffer_after_minutes: number;
  price_cents: number;
  /** Preço efetivamente exposto na página pública; nulo/undefined quando o tenant ocultou preços. */
  public_price_cents?: number | null;
  image_url?: string | null;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ProfessionalService {
  id: string;
  tenant_id: string;
  professional_id: string;
  service_id: string;
  custom_duration_minutes?: number;
  custom_price_cents?: number;
  commission_type?: "percentage" | "fixed" | null;
  commission_value?: number | null;
}

export interface AvailabilityRule {
  id: string;
  tenant_id: string;
  professional_id: string;
  day_of_week: number;
  is_working?: boolean;
  start_time: string;
  end_time: string;
  break_start_time?: string;
  break_end_time?: string;
}

export interface TimeOff {
  id: string;
  tenant_id: string;
  professional_id: string;
  start_at: string;
  end_at: string;
  reason?: string;
}

export interface Customer {
  id: string;
  tenant_id: string;
  name: string;
  phone: string;
  email?: string;
  consent_messages: boolean;
  notes?: string;
  created_at: string;
}

export interface Appointment {
  id: string;
  tenant_id: string;
  professional_id: string;
  service_id: string;
  customer_id?: string;
  start_at: string;
  end_at: string;
  service_name: string;
  duration_minutes: number;
  price_cents: number;
  service_version: number;
  status: AppointmentStatus;
  reminder_response_status?: "PENDING" | "CONFIRMED" | "RESCHEDULE" | "CANCELLED" | null;
  reminder_enabled?: boolean;
  reminder_offset_minutes?: number | null;
  reminder_channel?: "whatsapp" | "calendar";
  hold_expires_at?: string;
  hold_actor_id?: string;
  cancel_token: string;
  cancel_token_expires_at?: string;
  history_expires_at?: string;
  idempotency_key?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
  customer_name?: string;
  customer_phone?: string;
  customer_email?: string;
  professional_name?: string;
}

export interface NotificationLog {
  id: string;
  tenant_id: string;
  appointment_id?: string;
  channel: NotificationChannel;
  template: string;
  recipient: string;
  payload: Record<string, any>;
  status: NotificationStatus;
  error_message?: string;
  sent_at?: string;
  created_at: string;
}

export interface TimeSlot {
  time: string;
  startAt: string;
  endAt: string;
  professionalId: string;
  professionalName: string;
  available: boolean;
}
