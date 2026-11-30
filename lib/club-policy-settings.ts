import { z } from 'zod';

export const ClubPolicySettingsSchema = z.object({
  cancellation_credit_policy: z.enum(['always_return','return_before_deadline','never_return']),
  cancellation_deadline_hours: z.number().int().min(0).max(720),
  no_show_credit_policy: z.enum(['consume','return']),
}).strict();
export type ClubPolicySettings = z.infer<typeof ClubPolicySettingsSchema>;
export const DEFAULT_CLUB_POLICY_SETTINGS: ClubPolicySettings = {
  cancellation_credit_policy: 'return_before_deadline',
  cancellation_deadline_hours: 24,
  no_show_credit_policy: 'consume',
};
export function readClubPolicySettings(value: unknown): ClubPolicySettings {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
  const selected = Object.fromEntries(Object.keys(DEFAULT_CLUB_POLICY_SETTINGS).filter(k=>raw[k]!==undefined).map(k=>[k,raw[k]]));
  return ClubPolicySettingsSchema.parse({...DEFAULT_CLUB_POLICY_SETTINGS,...selected});
}
