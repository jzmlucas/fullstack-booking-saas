import { BookingEngine, ConfirmRequest, HoldRequest } from "./core/booking-engine";

export type CreateHoldParams = HoldRequest;
export type ConfirmBookingParams = ConfirmRequest;

/**
 * Compatibilidade com código legado.
 * O caminho crítico de agendamento agora está centralizado em BookingEngine,
 * evitando que existam duas implementações de concorrência diferentes.
 */
export async function createHold(params: CreateHoldParams) {
  const result = await BookingEngine.createHold(params);
  return {
    success: result.success,
    appointment: result.data,
    error: result.errorMessage,
    code: result.errorCode,
  };
}

export async function confirmBooking(params: ConfirmBookingParams) {
  const result = await BookingEngine.confirmBooking(params);
  return {
    success: result.success,
    appointment: result.data,
    error: result.errorMessage,
    code: result.errorCode,
  };
}

export async function cancelAppointment(cancelToken: string, reason?: string, tenantId?: string) {
  if (!tenantId) {
    return {
      success: false,
      error: "Tenant do agendamento não informado.",
    };
  }

  const result = await BookingEngine.cancelAppointment(tenantId, cancelToken, reason);
  return {
    success: result.success,
    appointment: result.data,
    error: result.errorMessage,
    code: result.errorCode,
  };
}
