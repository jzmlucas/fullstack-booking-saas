/** Pure policy evaluation. All times are UTC instants, not browser-local strings. */
export type ClubExitReason = 'cancelled' | 'no_show';
export type ClubCreditDecision = 'release' | 'consume';
export type ClubPolicy = {
  cancellation_credit_policy?: 'always_return' | 'return_before_deadline' | 'never_return';
  cancellation_deadline_hours?: number;
  no_show_credit_policy?: 'consume' | 'return';
};

export function decideClubCreditOnExit(input: {
  reason: ClubExitReason;
  appointmentStart: Date;
  eventTime: Date;
  policy: ClubPolicy;
}): ClubCreditDecision {
  const { reason, appointmentStart, eventTime, policy } = input;
  if (!Number.isFinite(appointmentStart.getTime()) || !Number.isFinite(eventTime.getTime())) {
    throw new Error('Invalid booking or event timestamp');
  }
  if (reason === 'no_show') return policy.no_show_credit_policy === 'return' ? 'release' : 'consume';
  const mode = policy.cancellation_credit_policy ?? 'return_before_deadline';
  if (mode === 'always_return') return 'release';
  if (mode === 'never_return') return 'consume';
  const hours = policy.cancellation_deadline_hours ?? 24;
  if (!Number.isInteger(hours) || hours < 0 || hours > 720) throw new Error('Invalid cancellation deadline');
  return appointmentStart.getTime() - eventTime.getTime() >= hours * 3600_000 ? 'release' : 'consume';
}
