/** Provider-independent, side-effect-free payment state rules. */
export type ClubPaymentState = 'pending' | 'confirmed' | 'overdue' | 'refunded' | 'failed' | 'canceled';
export type ClubPaymentEvent = 'PAYMENT_CREATED' | 'PAYMENT_CONFIRMED' | 'PAYMENT_RECEIVED' | 'PAYMENT_OVERDUE' | 'PAYMENT_REFUNDED' | 'PAYMENT_DELETED';
export function nextClubPaymentState(current: ClubPaymentState, event: ClubPaymentEvent): ClubPaymentState {
  if (event === 'PAYMENT_REFUNDED') return current === 'confirmed' ? 'refunded' : current;
  if (current === 'refunded' || current === 'canceled') return current;
  if (event === 'PAYMENT_CONFIRMED' || event === 'PAYMENT_RECEIVED') return 'confirmed';
  if (current === 'confirmed') return current;
  if (event === 'PAYMENT_OVERDUE') return 'overdue';
  if (event === 'PAYMENT_DELETED') return 'canceled';
  return current;
}
export function isClubPaymentEvent(value: string): value is ClubPaymentEvent {
  return ['PAYMENT_CREATED','PAYMENT_CONFIRMED','PAYMENT_RECEIVED','PAYMENT_OVERDUE','PAYMENT_REFUNDED','PAYMENT_DELETED'].includes(value);
}
