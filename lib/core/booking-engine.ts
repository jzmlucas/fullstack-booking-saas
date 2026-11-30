import type { HoldRequest, ConfirmRequest, RescheduleRequest, ManualBookingRequest, BookingResultCode, BookingResult } from "./booking-engine/shared";
import type { Appointment } from "@/lib/types";
export type { HoldRequest, ConfirmRequest, RescheduleRequest, ManualBookingRequest, BookingResultCode, BookingResult } from "./booking-engine/shared";
import { createHold, releaseHold } from "./booking-engine/holds";
import { confirmBooking } from "./booking-engine/confirmation";
import { rescheduleAtomic, cancelAppointment } from "./booking-engine/rescheduling";
import { createManualBooking, updateStatus, deleteAppointment } from "./booking-engine/staff-appointments";

/** Stable application-facing facade; transactional operations live by use case. */
export class BookingEngine {
static async createHold(req: HoldRequest): Promise<BookingResult<Appointment>> { return createHold(req); }
static async releaseHold(
    tenantId: string,
    holdId: string,
    holdActorId: string
  ): Promise<BookingResult<Appointment>> { return releaseHold(tenantId, holdId, holdActorId); }
static async confirmBooking(req: ConfirmRequest): Promise<BookingResult<Appointment>> { return confirmBooking(req); }
static async rescheduleAtomic(req: RescheduleRequest): Promise<BookingResult<Appointment>> { return rescheduleAtomic(req); }
static async cancelAppointment(
    tenantId: string,
    cancelToken: string,
    reason?: string,
    options?: { reminderAppointmentId: string; responseOutboxKey: string }
  ): Promise<BookingResult<Appointment>> { return cancelAppointment(tenantId, cancelToken, reason, options); }
static async createManualBooking(
    req: ManualBookingRequest
  ): Promise<BookingResult<Appointment>> { return createManualBooking(req); }
static async updateStatus(
    tenantId: string,
    appointmentId: string,
    status: "confirmed" | "completed" | "no_show" | "cancelled"
  ): Promise<BookingResult<Appointment>> { return updateStatus(tenantId, appointmentId, status); }
static async deleteAppointment(
    tenantId: string,
    appointmentId: string,
    actorId: string
  ): Promise<BookingResult<Appointment>> { return deleteAppointment(tenantId, appointmentId, actorId); }
}
