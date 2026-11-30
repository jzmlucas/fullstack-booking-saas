import type { PoolClient } from 'pg';
import { changeClubCreditTx } from './club-credits';

/**
 * Call only INSIDE the BookingEngine transaction, after the appointment is
 * persisted with status hold/confirmed and before COMMIT. The caller must
 * rollback the whole transaction on failure.
 *
 * Never accept subscription/benefit identifiers from an unauthenticated
 * public booking request without independently establishing entitlement.
 */
export async function reserveClubCreditForBookingTx(
  client: PoolClient,
  input: {
    tenantId: string;
    appointmentId: string;
    customerId: string;
    subscriptionId: string;
    benefitId: string;
  },
) {
  const { tenantId, appointmentId, customerId, subscriptionId, benefitId } = input;
  const appointment = await client.query(
    `SELECT customer_id, status FROM appointments
     WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,
    [tenantId, appointmentId],
  );
  if (appointment.rowCount !== 1 || appointment.rows[0].customer_id !== customerId) {
    throw new Error('Appointment customer mismatch');
  }
  if (!['hold', 'confirmed'].includes(appointment.rows[0].status)) {
    throw new Error('Appointment is not eligible for credit reservation');
  }

  // One booking cannot spend multiple club credits, even from different plans.
  // The unique partial index in migration 047 enforces this under concurrency.
  const existing = await client.query(
    `SELECT a.subscription_id, a.benefit_id
       FROM club_credit_ledger l
       JOIN club_credit_allocations a ON a.tenant_id=l.tenant_id AND a.id=l.allocation_id
      WHERE l.tenant_id=$1 AND l.appointment_id=$2 AND l.operation='reserve'
      LIMIT 1`,
    [tenantId, appointmentId],
  );
  if (existing.rowCount) {
    const row = existing.rows[0];
    if (row.subscription_id !== subscriptionId || row.benefit_id !== benefitId) {
      throw new Error('Appointment already linked to another club benefit');
    }
  }

  return changeClubCreditTx(client, { tenantId, appointmentId, subscriptionId, benefitId }, 'reserve');
}
