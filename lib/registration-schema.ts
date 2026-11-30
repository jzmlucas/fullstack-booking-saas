import { z } from "zod";
import {
  emailSchema,
  passwordSchema,
  phoneSchema,
  slugSchema,
} from "@/lib/api-validation";

export const TERMS_VERSION = "2026.10.1";
export const PRIVACY_VERSION = "2026.10.1";

const PlanSchema = z.enum(["essencial", "profissional", "equipe"]);
const BillingCycleSchema = z.enum(["monthly", "annual"]).default("annual");

/** Request contract for creating an account and its first establishment. */
export const RegisterSchema = z.object({
  name: z.string().trim().min(2, "Informe um nome válido.").max(120),
  slug: slugSchema,
  ownerName: z.string().trim().min(2, "Informe o nome do responsável.").max(120),
  email: emailSchema,
  password: passwordSchema,
  phone: phoneSchema.optional().or(z.literal("")),
  document: z.string().trim().min(11).max(18),
  plan: PlanSchema.default("profissional"),
  billingCycle: BillingCycleSchema,
  legalAccepted: z.literal(true, {
    error: "Aceite os Termos de Uso e a Política de Privacidade para continuar.",
  }),
  termsVersion: z.literal(TERMS_VERSION),
  privacyVersion: z.literal(PRIVACY_VERSION),
  // Missing Turnstile tokens are handled by the dedicated anti-abuse layer.
  turnstileToken: z.string().trim().max(4096).optional().or(z.literal("")),
}).strict();
