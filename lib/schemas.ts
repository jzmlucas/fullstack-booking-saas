import { z } from "zod";
import { emailSchema, isoDateSchema, isoDateTimeSchema, paginationLimitSchema, paginationOffsetSchema, phoneSchema, slugSchema, uuidSchema } from "./api-validation";

export const ServiceCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  duration_minutes: z.coerce.number().int().min(5).max(480).refine(v => v % 5 === 0),
  price_cents: z.coerce.number().int().min(0).max(100000000),
}).strict();

export const ServiceUpdateSchema = z.object({
  id: uuidSchema,
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  duration_minutes: z.coerce.number().int().min(5).max(480).refine(v => v % 5 === 0).optional(),
  price_cents: z.coerce.number().int().min(0).max(100000000).optional(),
  is_active: z.boolean().optional(),
  commission_settings: z.array(z.object({
    professional_id: uuidSchema,
    commission_type: z.enum(["percentage", "fixed"]),
    commission_value: z.coerce.number().min(0).max(1000000),
  }).strict()).max(200).optional(),
}).strict();

export const IdSchema = z.object({ id: uuidSchema }).strict();

export const CustomerUpdateSchema = z.object({
  id: uuidSchema,
  name: z.string().trim().min(2).max(255),
  phone: phoneSchema,
  email: z.union([emailSchema, z.literal("")]).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  consent_messages: z.boolean(),
}).strict();

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido.");
const RuleSchema = z.object({
  id: uuidSchema.optional(),
  day_of_week: z.number().int().min(0).max(6),
  is_working: z.boolean().optional(),
  start_time: TimeSchema,
  end_time: TimeSchema,
  break_start_time: TimeSchema.nullable().optional(),
  break_end_time: TimeSchema.nullable().optional(),
}).strict();

export const ProfessionalSchema = z.object({
  name: z.string().trim().min(2).max(120),
  bio: z.string().trim().max(1000).optional().nullable(),
  avatar_url: z.string().url().max(2048).optional().nullable(),
  commission_rate: z.coerce.number().min(0).max(100).default(0),
  has_custom_schedule: z.boolean().default(false),
  rules: z.array(RuleSchema).max(7).default([]),
}).strict();

export const ProfessionalUpdateSchema = z.object({
  id: uuidSchema,
  name: z.string().trim().min(2).max(120).optional(),
  bio: z.string().trim().max(1000).optional().nullable(),
  avatar_url: z.string().url().max(2048).optional().nullable(),
  commission_rate: z.coerce.number().min(0).max(100).optional(),
  has_custom_schedule: z.boolean().optional(),
  rules: z.array(RuleSchema).max(7).optional(),
}).strict();

export const AppointmentCreateSchema = z.object({
  professionalId: uuidSchema,
  serviceId: uuidSchema,
  startAt: isoDateTimeSchema,
  customerName: z.string().trim().min(2).max(120),
  customerPhone: phoneSchema,
  customerEmail: emailSchema.optional().or(z.literal("")),
  notes: z.string().trim().max(2000).optional().or(z.literal("")),
  idempotencyKey: z.string().trim().min(16).max(128).optional(),
}).strict();

export const AppointmentPatchSchema = z.object({
  id: uuidSchema,
  status: z.enum(["confirmed", "completed", "no_show", "cancelled"]).optional(),
  startAt: isoDateTimeSchema.optional(),
  professionalId: uuidSchema.optional(),
  serviceId: uuidSchema.optional(),
  serviceVersion: z.coerce.number().int().positive().optional(),
}).strict().refine(v => v.status !== undefined || v.startAt !== undefined, { message: "Informe status ou startAt." });

export const AppointmentQuerySchema = z.object({
  date: isoDateSchema.optional(),
  professionalId: z.union([uuidSchema, z.literal("all")]).optional(),
  serviceId: z.union([uuidSchema, z.literal("all")]).optional(),
  status: z.enum(["all", "confirmed", "completed", "no_show", "cancelled", "hold", "expired"]).default("all"),
  query: z.string().trim().max(120).optional(),
  limit: paginationLimitSchema.default(100),
  offset: paginationOffsetSchema.default(0),
}).strict();

export const GoogleReviewUrlSchema = z.string().trim().max(500).refine((value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (
      url.hostname === "g.page" ||
      url.hostname === "maps.app.goo.gl" ||
      url.hostname === "google.com" ||
      url.hostname.endsWith(".google.com")
    );
  } catch {
    return false;
  }
}, "Informe um link HTTPS do Google Maps ou do Perfil da Empresa no Google.");

const TenantSettingsInputSchema = z.object({
  online_booking_enabled: z.boolean(),
  show_prices_publicly: z.boolean(),
  show_professional_bios: z.boolean(),
  allow_customer_cancellation: z.boolean(),
  allow_customer_reschedule: z.boolean(),
  collect_customer_email: z.boolean(),
  require_customer_email: z.boolean(),
  google_review_prompt_enabled: z.boolean().optional(),
  google_review_url: GoogleReviewUrlSchema.optional(),
}).strict().superRefine((value, ctx) => {
  if (value.require_customer_email && !value.collect_customer_email) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["collect_customer_email"], message: "Para exigir e-mail, a coleta de e-mail também deve estar ativa." });
  }
  if (value.google_review_prompt_enabled && !value.google_review_url?.trim()) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["google_review_url"], message: "Configure o link do Google Maps antes de ativar o convite de avaliação." });
  }
});

export const SettingsSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: slugSchema,
  slot_step_minutes: z.coerce.number().int().refine(v => v === 15 || v === 30),
  min_lead_hours: z.coerce.number().min(0).max(168),
  max_lead_days: z.coerce.number().int().min(1).max(365),
  description: z.string().trim().max(1000).nullable().optional(),
  address_postal_code: z.union([z.string().regex(/^\d{8}$/), z.literal("")]).nullable().optional(),
  address_street: z.string().trim().max(180).nullable().optional(),
  address_number: z.string().trim().max(30).nullable().optional(),
  address_complement: z.string().trim().max(120).nullable().optional(),
  address_neighborhood: z.string().trim().max(120).nullable().optional(),
  address_city: z.string().trim().max(120).nullable().optional(),
  address_state: z.union([z.string().regex(/^[A-Z]{2}$/), z.literal("")]).nullable().optional(),
  address_latitude: z.number().min(-90).max(90).nullable().optional(),
  address_longitude: z.number().min(-180).max(180).nullable().optional(),
  public_display_name: z.string().trim().max(120).nullable().optional(),
  primary_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  theme_preset: z.string().trim().min(1).max(50).optional(),
  businessHours: z.array(z.object({
    id: uuidSchema.optional(),
    day_of_week: z.number().int().min(0).max(6),
    is_open: z.boolean(),
    open_time: TimeSchema,
    close_time: TimeSchema,
    break_start_time: TimeSchema.nullable().optional(),
    break_end_time: TimeSchema.nullable().optional(),
  }).strict()).max(7).optional(),
  tenantSettings: TenantSettingsInputSchema.optional(),
}).strict();

export const HoldSchema = z.object({
  professionalId: uuidSchema,
  serviceId: uuidSchema,
  startAt: isoDateTimeSchema,
  serviceVersion: z.coerce.number().int().positive(),
  turnstileToken: z.string().max(4096).optional(),
}).strict();

export const ReleaseHoldSchema = z.object({ holdId: uuidSchema }).strict();

export const BookSchema = z.object({
  holdId: uuidSchema,
  customerName: z.string().trim().min(2).max(120),
  customerPhone: phoneSchema,
  customerEmail: emailSchema.optional().or(z.literal("")),
  consentMessages: z.boolean().default(false),
  reminderEnabled: z.boolean().optional(),
  reminderOffsetMinutes: z.union([z.literal(30), z.literal(60), z.literal(120), z.literal(1440)]).optional(),
  clubBenefit: z.object({ subscriptionId: uuidSchema, benefitId: uuidSchema }).strict().optional(),
  idempotencyKey: z.string().trim().min(16).max(128).optional(),
}).strict();

export const ManageSchema = z.object({
  token: z.string().regex(/^(?:[a-f0-9]{64}|tok_[A-Za-z0-9_-]{8,128})$/i),
  action: z.enum(["cancel", "reschedule", "disable_messages", "reminder"]),
  reminderEnabled: z.boolean().optional(),
  reminderOffsetMinutes: z.union([z.literal(30), z.literal(60), z.literal(120), z.literal(1440)]).optional(),
  reason: z.string().trim().max(500).optional().or(z.literal("")),
  startAt: isoDateTimeSchema.optional(),
  professionalId: uuidSchema.optional(),
  serviceId: uuidSchema.optional(),
  serviceVersion: z.coerce.number().int().positive().optional(),
}).strict().superRefine((v, ctx) => {
  if (v.action === "reschedule" && !v.startAt) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Informe o novo horário." });
  if (v.action === "reminder" && v.reminderEnabled === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Informe a preferência de lembrete." });
});
