import { getAccessState } from "./billing-access";
import { getTenantSettings, TenantSettings } from "./tenant-settings";
import { Tenant } from "./types";

export function publicBookingAccess(tenant: {
  subscription_status?: any;
  trial_ends_at?: Date | string | null;
  asaas_subscription_id?: string | null;
  paid_until?: Date | string | null;
  promotional_access_until?: Date | string | null;
  past_due_since?: Date | string | null;
  current_period_end?: Date | string | null;
  timezone?: string | null;
}): {
  allowed: boolean;
  reason?: string;
  state: ReturnType<typeof getAccessState>["state"];
  accessEndsAt: string | null;
  daysRemaining: number | null;
} {
  const access = getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo");
  return {
    allowed: access.canBook,
    reason: access.reason || undefined,
    state: access.state,
    accessEndsAt: access.accessEndsAt,
    daysRemaining: access.daysRemaining,
  };
}


export async function getPublicTenantSettings(tenant: Tenant): Promise<TenantSettings> {
  return getTenantSettings(tenant.id, tenant.plan);
}

export async function publicBookingAvailability(tenant: Tenant) {
  const billing = publicBookingAccess(tenant);
  if (!billing.allowed) return { allowed: false, code: "SUBSCRIPTION_INACTIVE" as const, billing, settings: await getPublicTenantSettings(tenant) };
  const settings = await getPublicTenantSettings(tenant);
  if (!settings.online_booking_enabled) {
    return { allowed: false, code: "ONLINE_BOOKING_DISABLED" as const, billing, settings };
  }
  return { allowed: true as const, code: null, billing, settings };
}
