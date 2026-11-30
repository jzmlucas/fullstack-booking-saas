import { getAccessState } from "@/lib/billing-access";
import { resolveProfessionalId, resolveServiceId } from "@/lib/database-id-resolver";
import { db, pool } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { sendNotification } from "@/lib/notifications";
import {
  getLocalParts,
  getWeekdayFromDateString,
  isAppointmentInsideSchedule,
  isSlotAligned,
  scheduleFor,
  validateScheduleWindow,
} from "@/lib/schedule";
import { effectiveSettings } from "@/lib/tenant-settings";
import { Appointment, Customer } from "@/lib/types";
import { normalizePhoneE164, normalizeWhatsAppPhone } from "@/lib/utils";
import { enqueueWhatsApp, insertWhatsAppResponseOutbox } from "@/lib/whatsapp-jobs";
import { randomBytes } from "node:crypto";
import { reserveClubCreditForBookingTx } from "@/lib/club-booking-reservation";
import { recordCustomerMessageConsent } from "@/lib/customer-message-consent";

import * as shared from "./shared";
const { HOLD_MINUTES, maxActiveHoldsPerProfessionalDay, parseUtcIso, newCancelToken, newIdempotencyKey, lockProfessionals, getTenantConfig, buildDateString, loadEffectiveSchedule, validateTargetSlot, findActiveConflict } = shared;
type HoldRequest = shared.HoldRequest;
type ConfirmRequest = shared.ConfirmRequest;
type RescheduleRequest = shared.RescheduleRequest;
type ManualBookingRequest = shared.ManualBookingRequest;
type BookingResultCode = shared.BookingResultCode;
type BookingResult<T = Appointment> = shared.BookingResult<T>;

export async function createHold(req: HoldRequest): Promise<BookingResult<Appointment>> {
    const startDate = parseUtcIso(req.startAt);
    if (!startDate || startDate <= new Date()) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Escolha uma data e um horário futuros.",
      };
    }

    if (!Number.isInteger(req.serviceVersion) || req.serviceVersion < 1) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Os dados deste serviço mudaram. Atualize a página e escolha o horário novamente.",
      };
    }

    if (pool) {
      const databaseServiceId = await resolveServiceId(req.tenantId, req.serviceId);
      const databaseProfessionalId = await resolveProfessionalId(req.tenantId, req.professionalId);

      if (!databaseServiceId || !databaseProfessionalId || databaseProfessionalId === "any") {
        return {
          success: false,
          errorCode: "INVALID_DATA",
          errorMessage: "Serviço ou profissional não encontrado.",
        };
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        await lockProfessionals(client, req.tenantId, [databaseProfessionalId]);

        await client.query(
          `UPDATE appointments
              SET status = 'expired', updated_at = NOW()
            WHERE tenant_id = $1
              AND professional_id = $2
              AND status = 'hold'
              AND hold_expires_at <= NOW()`,
          [req.tenantId, databaseProfessionalId]
        );

        const tenant = await getTenantConfig(client, req.tenantId);
        if (!tenant) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "INVALID_DATA", errorMessage: "Estabelecimento não encontrado." };
        }

        const settings = effectiveSettings(tenant.plan, {
          tenant_id: tenant.id,
          online_booking_enabled: tenant.online_booking_enabled,
          show_prices_publicly: tenant.show_prices_publicly,
          show_professional_bios: tenant.show_professional_bios,
          allow_customer_cancellation: tenant.allow_customer_cancellation,
          allow_customer_reschedule: tenant.allow_customer_reschedule,
          collect_customer_email: tenant.collect_customer_email,
          require_customer_email: tenant.require_customer_email,
          whatsapp_reminders_enabled: tenant.whatsapp_reminders_enabled,
          whatsapp_reengagement_enabled: tenant.whatsapp_reengagement_enabled,
          reminder_hours: tenant.settings_reminder_hours,
        });
        if (!settings.online_booking_enabled) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "TENANT_UNAVAILABLE", errorMessage: "O agendamento online está desativado por este estabelecimento." };
        }

        if (!getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo").canBook) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "TENANT_UNAVAILABLE",
            errorMessage: "Este estabelecimento não está disponível para novos agendamentos.",
          };
        }

        const { rows: activeHoldRows } = await client.query(
          `SELECT COUNT(*)::int AS count
             FROM appointments
            WHERE tenant_id = $1
              AND professional_id = $2
              AND status = 'hold'
              AND hold_expires_at > NOW()
              AND (start_at AT TIME ZONE $3)::date = ($4::timestamptz AT TIME ZONE $3)::date`,
          [req.tenantId, databaseProfessionalId, tenant.timezone, startDate.toISOString()]
        );
        if (Number(activeHoldRows[0]?.count || 0) >= maxActiveHoldsPerProfessionalDay()) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "HOLD_CAPACITY_REACHED",
            errorMessage: "Há muitas reservas temporárias em andamento para este profissional. Tente novamente em alguns minutos.",
          };
        }

        const { rows: serviceRows } = await client.query(
          `SELECT id, name, duration_minutes, buffer_before_minutes, buffer_after_minutes,
                  price_cents, version, is_active
             FROM services
            WHERE id = $1 AND tenant_id = $2`,
          [databaseServiceId, req.tenantId]
        );
        const service = serviceRows[0];

        if (!service || !service.is_active) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Serviço indisponível ou desativado.",
          };
        }

        if (service.version !== req.serviceVersion) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "VERSION_MISMATCH",
            errorMessage: "Os dados deste serviço foram atualizados. Escolha o horário novamente.",
          };
        }

        const { rows: profRows } = await client.query(
          `SELECT id, name, is_active, has_custom_schedule
             FROM professionals
            WHERE id = $1 AND tenant_id = $2`,
          [databaseProfessionalId, req.tenantId]
        );
        const professional = profRows[0];

        if (!professional || !professional.is_active) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Profissional indisponível.",
          };
        }

        const { rows: linkRows } = await client.query(
          `SELECT custom_duration_minutes, custom_price_cents
             FROM professional_services
            WHERE tenant_id = $1 AND professional_id = $2 AND service_id = $3
            LIMIT 1`,
          [req.tenantId, databaseProfessionalId, databaseServiceId]
        );

        if (!linkRows[0]) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Este profissional não realiza o serviço selecionado.",
          };
        }

        const effectiveDuration = Number(
          linkRows[0].custom_duration_minutes ?? service.duration_minutes
        );
        const effectivePrice = Number(
          linkRows[0].custom_price_cents ?? service.price_cents
        );
        const totalMinutes =
          effectiveDuration +
          Number(service.buffer_before_minutes || 0) +
          Number(service.buffer_after_minutes || 0);

        const validation = await validateTargetSlot(client, {
          tenantId: req.tenantId,
          professional,
          service,
          startDate,
          totalMinutes,
          enforceLeadWindow: true,
        });

        if (!validation.ok) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: validation.code,
            errorMessage: validation.message,
          };
        }

        const conflict = await findActiveConflict(
          client,
          req.tenantId,
          databaseProfessionalId,
          startDate,
          validation.endDate
        );

        if (conflict) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "SLOT_TAKEN",
            errorMessage: "Este horário acabou de ser selecionado por outro cliente. Escolha outro horário.",
          };
        }

        const holdExpiresAt = new Date(Date.now() + HOLD_MINUTES * 60 * 1000);
        const cancelToken = newCancelToken();

        try {
          const { rows } = await client.query(
            `INSERT INTO appointments (
               tenant_id, professional_id, service_id, customer_id,
               start_at, end_at, service_name, duration_minutes, price_cents,
               service_version, status, hold_expires_at, hold_actor_id, cancel_token
             ) VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$8,$9,'hold',$10,$11,$12)
             RETURNING *`,
            [
              req.tenantId,
              databaseProfessionalId,
              databaseServiceId,
              startDate.toISOString(),
              validation.endDate.toISOString(),
              service.name,
              effectiveDuration,
              effectivePrice,
              service.version,
              holdExpiresAt.toISOString(),
              req.holdActorId || null,
              cancelToken,
            ]
          );

          await client.query("COMMIT");
          return {
            success: true,
            data: { ...rows[0], professional_name: professional.name } as Appointment,
          };
        } catch (err: any) {
          if (err?.code === "23P01") {
            await client.query("ROLLBACK");
            return {
              success: false,
              errorCode: "SLOT_TAKEN",
              errorMessage: "Este horário acabou de ser reservado por outra pessoa.",
            };
          }
          if (err?.code === "P0001") {
            await client.query("ROLLBACK");
            return {
              success: false,
              errorCode: "HOLD_LIMIT_REACHED",
              errorMessage: "Você já possui um horário temporariamente reservado neste estabelecimento.",
            };
          }
          throw err;
        }
      } catch (err: any) {
        await client.query("ROLLBACK").catch(() => {});
        console.error("[booking-hold] database failure", {
          tenantId: req.tenantId,
          professionalId: databaseProfessionalId,
          serviceId: databaseServiceId,
          code: err?.code,
          constraint: err?.constraint,
          detail: err?.detail,
          message: err?.message,
        });
        return {
          success: false,
          errorCode: "DB_ERROR",
          errorMessage: "Falha ao reservar o horário.",
        };
      } finally {
        client.release();
      }
    }

    // Fallback local: as operações abaixo são síncronas no trecho crítico,
    // portanto não há await entre o check e o push no mesmo processo.
    const service = db.services.find(
      (s) => s.id === req.serviceId && s.tenant_id === req.tenantId && s.is_active
    );
    const professional = db.professionals.find(
      (p) => p.id === req.professionalId && p.tenant_id === req.tenantId && p.is_active
    );
    const tenant = db.tenants.find((t) => t.id === req.tenantId);
    const link = db.professionalServices.find(
      (ps) =>
        ps.tenant_id === req.tenantId &&
        ps.professional_id === req.professionalId &&
        ps.service_id === req.serviceId
    );

    if (!service || !professional || !tenant || !link) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Serviço, profissional ou estabelecimento inválido.",
      };
    }

    if (!getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo").canBook) {
      return {
        success: false,
        errorCode: "TENANT_UNAVAILABLE",
        errorMessage: "Este estabelecimento não está disponível para novos agendamentos.",
      };
    }

    if (service.version !== req.serviceVersion) {
      return {
        success: false,
        errorCode: "VERSION_MISMATCH",
        errorMessage: "Os dados deste serviço foram atualizados. Escolha o horário novamente.",
      };
    }

    for (const app of db.appointments) {
      if (
        app.tenant_id === req.tenantId &&
        app.status === "hold" &&
        app.hold_expires_at &&
        new Date(app.hold_expires_at) <= new Date()
      ) {
        app.status = "expired";
      }
    }

    const effectiveDuration = link.custom_duration_minutes ?? service.duration_minutes;
    const totalMinutes =
      effectiveDuration +
      (service.buffer_before_minutes || 0) +
      (service.buffer_after_minutes || 0);
    const localStart = getLocalParts(startDate, tenant.timezone);
    const dateString = `${localStart.year}-${String(localStart.month).padStart(2, "0")}-${String(localStart.day).padStart(2, "0")}`;
    const dayOfWeek = getWeekdayFromDateString(dateString)!;
    const schedule = scheduleFor(
      tenant,
      professional,
      dayOfWeek,
      db.tenantBusinessHours,
      db.availabilityRules
    );

    if (
      validateScheduleWindow(schedule) ||
      !schedule.isWorking ||
      !isSlotAligned(startDate, dateString, tenant, schedule)
    ) {
      return {
        success: false,
        errorCode: "OUTSIDE_SCHEDULE",
        errorMessage: "Este horário está fora do expediente disponível ou durante o horário de almoço.",
      };
    }

    const endDate = new Date(startDate.getTime() + totalMinutes * 60000);
    if (!isAppointmentInsideSchedule(startDate, endDate, dateString, tenant, schedule)) {
      return {
        success: false,
        errorCode: "OUTSIDE_SCHEDULE",
        errorMessage: "Este horário está fora do expediente disponível ou durante o horário de almoço.",
      };
    }

    const timeOff = db.timeOffs.some(
      (to) =>
        to.tenant_id === req.tenantId &&
        to.professional_id === req.professionalId &&
        startDate < new Date(to.end_at) &&
        endDate > new Date(to.start_at)
    );
    if (timeOff) {
      return {
        success: false,
        errorCode: "TIME_OFF",
        errorMessage: "Este profissional está indisponível nesse horário.",
      };
    }

    const conflict = db.appointments.find(
      (app) =>
        app.tenant_id === req.tenantId &&
        app.professional_id === req.professionalId &&
        (app.status === "confirmed" ||
          (app.status === "hold" &&
            !!app.hold_expires_at &&
            new Date(app.hold_expires_at) > new Date())) &&
        startDate < new Date(app.end_at) &&
        endDate > new Date(app.start_at)
    );
    if (conflict) {
      return {
        success: false,
        errorCode: "SLOT_TAKEN",
        errorMessage: "Este horário acabou de ser selecionado por outro cliente.",
      };
    }

    const activeHoldsForDay = db.appointments.filter((app) => {
      if (
        app.tenant_id !== req.tenantId ||
        app.professional_id !== req.professionalId ||
        app.status !== "hold" ||
        !app.hold_expires_at ||
        new Date(app.hold_expires_at) <= new Date()
      ) {
        return false;
      }
      return buildDateString(new Date(app.start_at), tenant.timezone).dateString === dateString;
    }).length;
    if (activeHoldsForDay >= maxActiveHoldsPerProfessionalDay()) {
      return {
        success: false,
        errorCode: "HOLD_CAPACITY_REACHED",
        errorMessage: "Há muitas reservas temporárias em andamento para este profissional. Tente novamente em alguns minutos.",
      };
    }

    if (
      req.holdActorId &&
      db.appointments.some(
        (app) =>
          app.tenant_id === req.tenantId &&
          app.hold_actor_id === req.holdActorId &&
          app.status === "hold" &&
          !!app.hold_expires_at &&
          new Date(app.hold_expires_at) > new Date()
      )
    ) {
      return {
        success: false,
        errorCode: "HOLD_LIMIT_REACHED",
        errorMessage: "Você já possui um horário temporariamente reservado neste estabelecimento.",
      };
    }

    const hold: Appointment = {
      id: `app-hold-${Date.now()}-${randomBytes(5).toString("hex")}`,
      tenant_id: req.tenantId,
      professional_id: req.professionalId,
      service_id: req.serviceId,
      start_at: startDate.toISOString(),
      end_at: endDate.toISOString(),
      service_name: service.name,
      duration_minutes: effectiveDuration,
      price_cents: link.custom_price_cents ?? service.price_cents,
      service_version: service.version,
      status: "hold",
      hold_expires_at: new Date(Date.now() + HOLD_MINUTES * 60 * 1000).toISOString(),
      hold_actor_id: req.holdActorId,
      cancel_token: newCancelToken(),
      professional_name: professional.name,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    db.appointments.push(hold);
    return { success: true, data: hold };
  }

export async function releaseHold(
    tenantId: string,
    holdId: string,
    holdActorId: string
  ): Promise<BookingResult<Appointment>> {
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows: baseRows } = await client.query(
          `SELECT professional_id
             FROM appointments
            WHERE id = $1 AND tenant_id = $2`,
          [holdId, tenantId]
        );
        const base = baseRows[0];
        if (!base) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "INVALID_DATA", errorMessage: "Reserva temporária não encontrada." };
        }

        await lockProfessionals(client, tenantId, [base.professional_id]);
        const { rows } = await client.query(
          `SELECT * FROM appointments
            WHERE id = $1 AND tenant_id = $2
            FOR UPDATE`,
          [holdId, tenantId]
        );
        const hold = rows[0];
        if (
          !hold ||
          hold.status !== "hold" ||
          hold.hold_actor_id !== holdActorId
        ) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "INVALID_DATA", errorMessage: "Esta reserva não pode ser liberada." };
        }

        const { rows: releasedRows } = await client.query(
          `UPDATE appointments
              SET status = 'cancelled', hold_expires_at = NULL, updated_at = NOW()
            WHERE id = $1 AND tenant_id = $2 AND status = 'hold'
            RETURNING *`,
          [holdId, tenantId]
        );
        await client.query("COMMIT");
        return { success: true, data: releasedRows[0] as Appointment };
      } catch (err: any) {
        await client.query("ROLLBACK").catch(() => {});
        return { success: false, errorCode: "DB_ERROR", errorMessage: "Não foi possível liberar a reserva." };
      } finally {
        client.release();
      }
    }

    const hold = db.appointments.find((a) => a.id === holdId && a.tenant_id === tenantId);
    if (!hold || hold.status !== "hold" || hold.hold_actor_id !== holdActorId) {
      return { success: false, errorCode: "INVALID_DATA", errorMessage: "Esta reserva não pode ser liberada." };
    }
    hold.status = "cancelled";
    hold.hold_expires_at = undefined;
    hold.updated_at = new Date().toISOString();
    return { success: true, data: hold };
  }
