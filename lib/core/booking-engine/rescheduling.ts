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

export async function rescheduleAtomic(req: RescheduleRequest): Promise<BookingResult<Appointment>> {
    const startDate = parseUtcIso(req.newStartAt);
    if (!startDate) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Escolha um novo horário válido.",
      };
    }

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        if (!req.cancelToken && !req.appointmentId) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Não foi possível encontrar este agendamento. Atualize a página e tente novamente.",
          };
        }

        // Não misture identificadores opcionais na mesma cláusula OR.
        // Além de deixar a intenção mais clara, isso evita que o PostgreSQL
        // precise inferir um mesmo parâmetro em contextos diferentes.
        let currentRows: any[] = [];

        if (req.appointmentId) {
          const result = await client.query(
            `SELECT id, tenant_id, professional_id, service_id, service_version,
                    customer_id, cancel_token, status
               FROM appointments
              WHERE tenant_id = $1::uuid
                AND id = $2::uuid
              LIMIT 1`,
            [req.tenantId, req.appointmentId]
          );
          currentRows = result.rows;
        } else if (req.cancelToken) {
          const result = await client.query(
            `SELECT id, tenant_id, professional_id, service_id, service_version,
                    customer_id, cancel_token, status
               FROM appointments
              WHERE tenant_id = $1::uuid
                AND cancel_token = $2::text
              LIMIT 1`,
            [req.tenantId, req.cancelToken]
          );
          currentRows = result.rows;
        }

        const current = currentRows[0];

        if (!current || current.status !== "confirmed") {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Agendamento ativo não encontrado.",
          };
        }

        const { rows: settingRows } = await client.query(
          `SELECT t.plan, ts.allow_customer_reschedule
             FROM tenants t
             LEFT JOIN tenant_settings ts ON ts.tenant_id = t.id
            WHERE t.id = $1`,
          [req.tenantId]
        );
        const rescheduleSettings = effectiveSettings(settingRows[0]?.plan || "essencial", settingRows[0]);
        if (!req.initiatedByStaff && !rescheduleSettings.allow_customer_reschedule) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "INVALID_DATA", errorMessage: "O reagendamento pelo cliente está desativado para este estabelecimento." };
        }

        const targetProfessionalId = req.newProfessionalId
          ? await resolveProfessionalId(req.tenantId, req.newProfessionalId)
          : current.professional_id;
        const targetServiceId = req.newServiceId
          ? await resolveServiceId(req.tenantId, req.newServiceId)
          : current.service_id;

        if (!targetProfessionalId || !targetServiceId || targetProfessionalId === "any") {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Profissional ou serviço inválido.",
          };
        }

        await lockProfessionals(client, req.tenantId, [
          current.professional_id,
          targetProfessionalId,
        ]);

        // Recarrega o registro depois dos locks para impedir que outra operação
        // de agenda altere o mesmo agendamento enquanto validamos o destino.
        const { rows: lockedRows } = await client.query(
          `SELECT a.*, p.name AS professional_name, t.slug, t.name AS tenant_name,
                  t.timezone, ts.reminder_hours, c.name AS customer_name, c.phone AS customer_phone,
                  c.email AS customer_email, c.consent_messages
             FROM appointments a
             JOIN professionals p ON p.id = a.professional_id
             JOIN tenants t ON t.id = a.tenant_id
             LEFT JOIN tenant_settings ts ON ts.tenant_id = a.tenant_id
             LEFT JOIN customers c ON c.id = a.customer_id
            WHERE a.id = $1::uuid AND a.tenant_id = $2::uuid
            FOR UPDATE OF a`,
          [current.id, req.tenantId]
        );
        const lockedCurrent = lockedRows[0];

        if (!lockedCurrent || lockedCurrent.status !== "confirmed") {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Este agendamento foi atualizado. Atualize a página para ver os dados mais recentes.",
          };
        }

        const { rows: profRows } = await client.query(
          `SELECT id, name, is_active, has_custom_schedule
             FROM professionals
            WHERE id = $1::uuid AND tenant_id = $2::uuid`,
          [targetProfessionalId, req.tenantId]
        );
        const professional = profRows[0];

        const { rows: serviceRows } = await client.query(
          `SELECT id, name, duration_minutes, buffer_before_minutes, buffer_after_minutes,
                  price_cents, version, is_active
             FROM services
            WHERE id = $1::uuid AND tenant_id = $2::uuid`,
          [targetServiceId, req.tenantId]
        );
        const service = serviceRows[0];

        if (!professional?.is_active || !service?.is_active) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "O profissional ou serviço não está disponível.",
          };
        }

        const { rows: linkRows } = await client.query(
          `SELECT custom_duration_minutes, custom_price_cents
             FROM professional_services
            WHERE tenant_id = $1::uuid AND professional_id = $2::uuid AND service_id = $3::uuid
            LIMIT 1`,
          [req.tenantId, targetProfessionalId, targetServiceId]
        );
        if (!linkRows[0]) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Este profissional não realiza o serviço selecionado.",
          };
        }

        if (
          req.serviceVersion !== undefined &&
          Number(req.serviceVersion) !== Number(service.version)
        ) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "VERSION_MISMATCH",
            errorMessage: "O serviço foi atualizado. Escolha o horário novamente.",
          };
        }

        const effectiveDuration = Number(
          linkRows[0].custom_duration_minutes ?? service.duration_minutes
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
          targetProfessionalId,
          startDate,
          validation.endDate,
          lockedCurrent.id
        );
        if (conflict) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "SLOT_TAKEN",
            errorMessage: "O novo horário já está ocupado.",
          };
        }

        try {
          const { rows: updatedRows } = await client.query(
            `UPDATE appointments
                SET professional_id = $1,
                    service_id = $2,
                    start_at = $3,
                    end_at = $4,
                    service_name = $5,
                    duration_minutes = $6,
                    price_cents = $7,
                    service_version = $8,
                    reminder_sent = false,
                    reminder_sent_at = NULL,
                     reminder_push_attempted_at = NULL,
                     reminder_push_sent_at = NULL,
                    reminder_lock_at = NULL,
                    reminder_response_status = NULL,
                    last_reminder_status = NULL,
                     reminder_due_at = CASE WHEN reminder_enabled AND reminder_channel='whatsapp'
                       AND COALESCE((SELECT ts.whatsapp_reminders_enabled FROM tenant_settings ts WHERE ts.tenant_id=$10::uuid), false)
                       THEN $3 - (COALESCE(reminder_offset_minutes,
                         GREATEST(1, LEAST(2, COALESCE((SELECT ts.reminder_hours FROM tenant_settings ts WHERE ts.tenant_id=$10::uuid),2))) * 60) * INTERVAL '1 minute')
                       ELSE NULL END,
                    notes = CASE
                      WHEN notes IS NULL OR notes = '' THEN 'Reagendamento'
                      ELSE notes || E'\\nReagendado em ' || NOW()::text
                    END,
                    updated_at = NOW()
              WHERE id = $9::uuid AND tenant_id = $10::uuid AND status = 'confirmed'
              RETURNING *`,
            [
              targetProfessionalId,
              targetServiceId,
              startDate.toISOString(),
              validation.endDate.toISOString(),
              service.name,
              effectiveDuration,
              Number(linkRows[0].custom_price_cents ?? service.price_cents),
              service.version,
              lockedCurrent.id,
              req.tenantId,
            ]
          );

          if (!updatedRows[0]) {
            await client.query("ROLLBACK");
            return {
              success: false,
              errorCode: "INVALID_DATA",
              errorMessage: "Este agendamento foi atualizado. Atualize a página para ver os dados mais recentes.",
            };
          }

          await client.query("COMMIT");

          const appointment = {
            ...updatedRows[0],
            customer_name: lockedCurrent.customer_name,
            customer_phone: lockedCurrent.customer_phone,
            customer_email: lockedCurrent.customer_email,
            professional_name: professional.name,
          } as Appointment;

          if (lockedCurrent.customer_phone && lockedCurrent.consent_messages) {
            const formatted = startDate.toLocaleString("pt-BR", {
              timeZone: lockedCurrent.timezone || "America/Sao_Paulo",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            });
          enqueueWhatsApp("reschedule", { tenantId: req.tenantId, appointmentId: appointment.id, kind: "reschedule", priority: 3 }, { priority: 3, jobId: `reschedule-${appointment.id}-${new Date(appointment.updated_at).getTime()}` }).catch(console.error);
          }

          return { success: true, data: appointment };
        } catch (err: any) {
          if (err?.code === "23P01") {
            await client.query("ROLLBACK");
            return {
              success: false,
              errorCode: "SLOT_TAKEN",
              errorMessage: "O novo horário acabou de ser ocupado.",
            };
          }
          throw err;
        }
      } catch (err: any) {
        await client.query("ROLLBACK").catch(() => {});
        return {
          success: false,
          errorCode: "DB_ERROR",
          errorMessage: "Falha ao reagendar.",
        };
      } finally {
        client.release();
      }
    }

    const current = db.appointments.find(
      (a) =>
        a.tenant_id === req.tenantId &&
        (req.appointmentId ? a.id === req.appointmentId : a.cancel_token === req.cancelToken && (!a.cancel_token_expires_at || new Date(a.cancel_token_expires_at) > new Date())) &&
        a.status === "confirmed"
    );
    if (!current) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Agendamento ativo não encontrado.",
      };
    }

    const targetProfessionalId = req.newProfessionalId || current.professional_id;
    const targetServiceId = req.newServiceId || current.service_id;
    const professional = db.professionals.find(
      (p) =>
        p.id === targetProfessionalId &&
        p.tenant_id === req.tenantId &&
        p.is_active
    );
    const service = db.services.find(
      (s) =>
        s.id === targetServiceId &&
        s.tenant_id === req.tenantId &&
        s.is_active
    );
    const link = db.professionalServices.find(
      (ps) =>
        ps.tenant_id === req.tenantId &&
        ps.professional_id === targetProfessionalId &&
        ps.service_id === targetServiceId
    );

    if (!professional || !service || !link) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Profissional ou serviço indisponível.",
      };
    }

    if (
      req.serviceVersion !== undefined &&
      Number(req.serviceVersion) !== Number(service.version)
    ) {
      return {
        success: false,
        errorCode: "VERSION_MISMATCH",
        errorMessage: "O serviço foi atualizado. Escolha o horário novamente.",
      };
    }

    const tenant = db.tenants.find((t) => t.id === req.tenantId)!;
    const effectiveDuration = link.custom_duration_minutes ?? service.duration_minutes;
    const totalMinutes =
      effectiveDuration +
      (service.buffer_before_minutes || 0) +
      (service.buffer_after_minutes || 0);
    const local = getLocalParts(startDate, tenant.timezone);
    const dateString = `${local.year}-${String(local.month).padStart(2, "0")}-${String(local.day).padStart(2, "0")}`;
    const dayOfWeek = getWeekdayFromDateString(dateString)!;
    const schedule = scheduleFor(
      tenant,
      professional,
      dayOfWeek,
      db.tenantBusinessHours,
      db.availabilityRules
    );

    const endDate = new Date(startDate.getTime() + totalMinutes * 60000);
    if (
      validateScheduleWindow(schedule) ||
      !schedule.isWorking ||
      !isSlotAligned(startDate, dateString, tenant, schedule) ||
      !isAppointmentInsideSchedule(startDate, endDate, dateString, tenant, schedule)
    ) {
      return {
        success: false,
        errorCode: "OUTSIDE_SCHEDULE",
        errorMessage: "O novo horário está fora do expediente.",
      };
    }

    const timeOff = db.timeOffs.some(
      (to) =>
        to.tenant_id === req.tenantId &&
        to.professional_id === targetProfessionalId &&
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
      (a) =>
        a.id !== current.id &&
        a.tenant_id === req.tenantId &&
        a.professional_id === targetProfessionalId &&
        (a.status === "confirmed" ||
          (a.status === "hold" &&
            !!a.hold_expires_at &&
            new Date(a.hold_expires_at) > new Date())) &&
        startDate < new Date(a.end_at) &&
        endDate > new Date(a.start_at)
    );
    if (conflict) {
      return {
        success: false,
        errorCode: "SLOT_TAKEN",
        errorMessage: "O novo horário já está ocupado.",
      };
    }

    current.professional_id = targetProfessionalId;
    current.service_id = targetServiceId;
    current.start_at = startDate.toISOString();
    current.end_at = endDate.toISOString();
    current.service_name = service.name;
    current.duration_minutes = effectiveDuration;
    current.price_cents = link.custom_price_cents ?? service.price_cents;
    current.service_version = service.version;
    current.professional_name = professional.name;
    current.updated_at = new Date().toISOString();

    return { success: true, data: current };
  }

export async function cancelAppointment(
    tenantId: string,
    cancelToken: string,
    reason?: string,
    options?: { reminderAppointmentId: string; responseOutboxKey: string }
  ): Promise<BookingResult<Appointment>> {
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const { rows: baseRows } = await client.query(
          `SELECT id, professional_id
             FROM appointments
            WHERE tenant_id = $1 AND cancel_token = $2 AND cancel_token_expires_at > NOW()`,
          [tenantId, cancelToken]
        );
        const base = baseRows[0];
        if (!base) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Agendamento não encontrado.",
          };
        }

        await lockProfessionals(client, tenantId, [base.professional_id]);

        const { rows } = await client.query(
          `SELECT a.*, p.name AS professional_name, t.name AS tenant_name,
                  t.timezone, ts.reminder_hours, c.name AS customer_name, c.phone AS customer_phone,
                  c.email AS customer_email, c.consent_messages
             FROM appointments a
             JOIN professionals p ON p.id = a.professional_id
             JOIN tenants t ON t.id = a.tenant_id
             LEFT JOIN tenant_settings ts ON ts.tenant_id = a.tenant_id
             LEFT JOIN customers c ON c.id = a.customer_id
            WHERE a.id = $1 AND a.tenant_id = $2
            FOR UPDATE OF a`,
          [base.id, tenantId]
        );
        const appointment = rows[0];

        if (!appointment) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Agendamento não encontrado.",
          };
        }

        if (options && (appointment.id !== options.reminderAppointmentId ||
          appointment.status !== "confirmed" || appointment.reminder_response_status !== "PENDING")) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "INVALID_DATA", errorMessage: "Resposta ao lembrete indisponível." };
        }

        if (options) {
          const deadline = await client.query(`SELECT $1::timestamptz > clock_timestamp() AS allowed`, [appointment.start_at]);
          if (!deadline.rows[0]?.allowed) {
            await client.query("ROLLBACK");
            return { success: false, errorCode: "INVALID_DATA", errorMessage: "Prazo para responder ao lembrete encerrado." };
          }
        }

        const { rows: cancelSettingRows } = await client.query(
          `SELECT t.plan, ts.allow_customer_cancellation
             FROM tenants t
             LEFT JOIN tenant_settings ts ON ts.tenant_id = t.id
            WHERE t.id = $1`,
          [tenantId]
        );
        const cancelSettings = effectiveSettings(cancelSettingRows[0]?.plan || "essencial", cancelSettingRows[0]);
        if (!cancelSettings.allow_customer_cancellation) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "INVALID_DATA", errorMessage: "O cancelamento pelo cliente está desativado para este estabelecimento." };
        }

        if (appointment.status === "cancelled") {
          await client.query("COMMIT");
          return { success: true, data: appointment as Appointment };
        }

        if (!["confirmed", "hold"].includes(appointment.status)) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Este agendamento não pode mais ser cancelado.",
          };
        }

        const { rows: updatedRows } = await client.query(
          `UPDATE appointments
              SET status = 'cancelled',
                  hold_expires_at = NULL,
                  reminder_response_status = CASE WHEN $4::boolean THEN 'CANCELLED' ELSE reminder_response_status END,
                  notes = $2,
                  updated_at = NOW()
            WHERE id = $1 AND tenant_id = $3
              AND (NOT $4::boolean OR (status='confirmed' AND reminder_response_status='PENDING' AND start_at>clock_timestamp()))
            RETURNING *`,
          [
            appointment.id,
            reason?.trim()
              ? `Cancelado pelo cliente. Motivo: ${reason.trim()}`
              : "Cancelado pelo cliente.",
            tenantId,
            Boolean(options),
          ]
        );

        if (!updatedRows.length) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "INVALID_DATA", errorMessage: "Prazo para responder ao lembrete encerrado." };
        }

        if (options) {
          await insertWhatsAppResponseOutbox(client,
            { tenantId, appointmentId: appointment.id, kind: "response", responseType: "cancellation", priority: 3 },
            options.responseOutboxKey);
        }

        await client.query("COMMIT");

        if (appointment.customer_phone && appointment.consent_messages) {
          const formatted = new Date(appointment.start_at).toLocaleString("pt-BR", {
            timeZone: appointment.timezone || "America/Sao_Paulo",
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          });
          enqueueWhatsApp("cancellation", { tenantId, appointmentId: appointment.id, kind: "cancellation", priority: 3 }, { priority: 3, jobId: `cancellation-${appointment.id}` }).catch(console.error);
          pool.query(`SELECT u.name,u.email FROM tenant_members m JOIN account_users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.role='owner' AND m.is_active=true AND u.is_active=true AND u.email_verified=true LIMIT 1`,[tenantId]).then(({rows})=>{
            if(rows[0]) sendEmail({to:rows[0].email,subject:"Agendamento cancelado",html:`<p>Um cliente cancelou um agendamento pelo link de gestão.</p><p>Acesse o painel para consultar os detalhes.</p>`}).catch(console.error);
          }).catch(console.error);
        }

        return { success: true, data: updatedRows[0] as Appointment };
      } catch (err: any) {
        await client.query("ROLLBACK").catch(() => {});
        return {
          success: false,
          errorCode: "DB_ERROR",
          errorMessage: "Erro ao cancelar agendamento.",
        };
      } finally {
        client.release();
      }
    }

    const memoryCancelSettings = effectiveSettings(db.tenants.find((t) => t.id === tenantId)?.plan || "essencial", (db as any).tenantSettings?.find((x: any) => x.tenant_id === tenantId));
    if (!memoryCancelSettings.allow_customer_cancellation) return { success: false, errorCode: "INVALID_DATA", errorMessage: "O cancelamento pelo cliente está desativado para este estabelecimento." };

    const appointment = db.appointments.find(
      (a) => a.tenant_id === tenantId && a.cancel_token === cancelToken && (!a.cancel_token_expires_at || new Date(a.cancel_token_expires_at) > new Date())
    );
    if (options && (!appointment || appointment.id !== options.reminderAppointmentId ||
      appointment.status !== "confirmed" || appointment.reminder_response_status !== "PENDING" ||
      new Date(appointment.start_at).getTime() <= Date.now())) {
      return { success: false, errorCode: "INVALID_DATA", errorMessage: "Prazo para responder ao lembrete encerrado." };
    }
    if (!appointment) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Agendamento não encontrado.",
      };
    }
    if (appointment.status === "cancelled") {
      return { success: true, data: appointment };
    }
    if (!["confirmed", "hold"].includes(appointment.status)) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Este agendamento não pode mais ser cancelado.",
      };
    }

    appointment.status = "cancelled";
    if (options) appointment.reminder_response_status = "CANCELLED";
    appointment.hold_expires_at = undefined;
    appointment.notes = reason?.trim()
      ? `Cancelado pelo cliente. Motivo: ${reason.trim()}`
      : "Cancelado pelo cliente.";
    appointment.updated_at = new Date().toISOString();

    return { success: true, data: appointment };
  }
