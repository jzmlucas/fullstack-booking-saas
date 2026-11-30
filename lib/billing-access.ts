import { SubscriptionStatus } from "./types";

const DAY_MS = 86_400_000;
export const BILLING_GRACE_DAYS = 7;

export interface BillingAccessInput {
  subscription_status?: SubscriptionStatus | string | null;
  trial_ends_at?: Date | string | null;
  paid_until?: Date | string | null;
  past_due_since?: Date | string | null;
  current_period_end?: Date | string | null;
  promotional_access_until?: Date | string | null;
  asaas_subscription_id?: string | null;
}

export type BillingAccessState = "trialing" | "active" | "past_due" | "suspended" | "canceled";

export interface AccessState {
  state: BillingAccessState;
  subscriptionStatus: SubscriptionStatus | string | null;
  allowed: boolean;
  canUsePanel: boolean;
  canBook: boolean;
  canSendWhatsApp: boolean;
  canUseBilling: boolean;
  reason: string | null;
  trialEndsAt: string | null;
  paidUntil: string | null;
  pastDueSince: string | null;
  graceEndsAt: string | null;
  accessEndsAt: string | null;
  daysRemaining: number | null;
  isTrial: boolean;
  isPastDue: boolean;
  isBlocked: boolean;
}

function asDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function calendarDate(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function calendarDaysUntil(target: Date, now: Date, timeZone = "America/Sao_Paulo"): number {
  const targetDay = calendarDate(target, timeZone);
  const nowDay = calendarDate(now, timeZone);
  const targetUtc = new Date(`${targetDay}T00:00:00Z`).getTime();
  const nowUtc = new Date(`${nowDay}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((targetUtc - nowUtc) / DAY_MS));
}

function iso(date: Date | null): string | null {
  return date ? date.toISOString() : null;
}

/**
 * Fonte única da verdade para acesso comercial.
 * O status gravado é apenas um sinal; datas de trial, pagamento e tolerância
 * têm precedência para impedir que um worker/webhook atrasado libere acesso.
 */
export function getAccessState(
  tenant: BillingAccessInput,
  now = new Date(),
  timeZone = "America/Sao_Paulo"
): AccessState {
  const subscriptionStatus = tenant.subscription_status ?? null;
  const trialEndsAt = asDate(tenant.trial_ends_at);
  const paidUntil = asDate(tenant.paid_until);
  const currentPeriodEnd = asDate(tenant.current_period_end);
  const promotionalAccessUntil = asDate(tenant.promotional_access_until);
  const explicitPastDueSince = asDate(tenant.past_due_since);
  const trialActive = Boolean(trialEndsAt && trialEndsAt.getTime() > now.getTime() && !paidUntil);

  if (trialActive && subscriptionStatus !== "canceled") {
    return {
      state: "trialing",
      subscriptionStatus,
      allowed: true,
      canUsePanel: true,
      canBook: true,
      canSendWhatsApp: true,
      canUseBilling: true,
      reason: null,
      trialEndsAt: iso(trialEndsAt),
      paidUntil: iso(paidUntil),
      pastDueSince: iso(explicitPastDueSince),
      graceEndsAt: null,
      accessEndsAt: iso(trialEndsAt),
      daysRemaining: trialEndsAt ? calendarDaysUntil(trialEndsAt, now, timeZone) : null,
      isTrial: true,
      isPastDue: false,
      isBlocked: false,
    };
  }

  const normalPaidUntil = paidUntil && (!promotionalAccessUntil || paidUntil.getTime() > promotionalAccessUntil.getTime()) ? paidUntil : null;
  const effectivePaidUntil = [normalPaidUntil, promotionalAccessUntil].filter((date): date is Date => Boolean(date && date.getTime() > now.getTime())).sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

  if (effectivePaidUntil) {
    return {
      state: "active",
      subscriptionStatus,
      allowed: true,
      canUsePanel: true,
      canBook: true,
      canSendWhatsApp: true,
      canUseBilling: true,
      reason: null,
      trialEndsAt: iso(trialEndsAt),
      paidUntil: iso(effectivePaidUntil),
      pastDueSince: iso(explicitPastDueSince),
      graceEndsAt: null,
      accessEndsAt: iso(effectivePaidUntil),
      daysRemaining: calendarDaysUntil(effectivePaidUntil, now, timeZone),
      isTrial: false,
      isPastDue: false,
      isBlocked: false,
    };
  }

  const inferredPastDueSince = explicitPastDueSince ?? paidUntil ?? currentPeriodEnd ?? (trialEndsAt && tenant.asaas_subscription_id ? trialEndsAt : null);
  const graceEndsAt = inferredPastDueSince
    ? new Date(inferredPastDueSince.getTime() + BILLING_GRACE_DAYS * DAY_MS)
    : null;

  if (
    inferredPastDueSince &&
    graceEndsAt &&
    graceEndsAt.getTime() > now.getTime() &&
    tenant.asaas_subscription_id &&
    subscriptionStatus !== "canceled"
  ) {
    return {
      state: "past_due",
      subscriptionStatus,
      allowed: true,
      canUsePanel: true,
      canBook: true,
      canSendWhatsApp: true,
      canUseBilling: true,
      reason: null,
      trialEndsAt: iso(trialEndsAt),
      paidUntil: iso(paidUntil),
      pastDueSince: iso(inferredPastDueSince),
      graceEndsAt: iso(graceEndsAt),
      accessEndsAt: iso(graceEndsAt),
      daysRemaining: calendarDaysUntil(graceEndsAt, now, timeZone),
      isTrial: false,
      isPastDue: true,
      isBlocked: false,
    };
  }

  const state: BillingAccessState =
    subscriptionStatus === "suspended" || subscriptionStatus === "past_due"
      ? "suspended"
      : "canceled";

  return {
    state,
    subscriptionStatus,
    allowed: false,
    canUsePanel: false,
    canBook: false,
    canSendWhatsApp: false,
    canUseBilling: true,
    reason:
      state === "suspended"
        ? "A conta está suspensa por falta de pagamento. Regularize o plano para continuar usando o FolhaAgenda."
        : trialEndsAt && trialEndsAt.getTime() <= now.getTime() && !tenant.asaas_subscription_id
          ? "O período de teste terminou. Assine um plano para continuar usando o FolhaAgenda."
          : "A assinatura deste estabelecimento não está ativa. Assine ou regularize o plano para continuar.",
    trialEndsAt: iso(trialEndsAt),
    paidUntil: iso(paidUntil),
    pastDueSince: iso(inferredPastDueSince),
    graceEndsAt: iso(graceEndsAt),
    accessEndsAt: null,
    daysRemaining: 0,
    isTrial: false,
    isPastDue: false,
    isBlocked: true,
  };
}

export function billingAccessInputFromTenant(tenant: BillingAccessInput): BillingAccessInput {
  return tenant;
}
