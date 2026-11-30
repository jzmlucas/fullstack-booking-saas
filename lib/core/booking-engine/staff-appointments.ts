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

export async function createManualBooking(
    req: ManualBookingRequest
  ): Promise<BookingResult<Appointment>> {
    const startDate = parseUtcIso(req.startAt);
    if (!startDate) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Escolha um horário válido.",
      };
    }

    const customerName = String(req.customerName || "").trim();
    if (customerName.length < 2 || customerName.length > 120) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Nome do cliente inválido.",
      };
    }

    let phone: string;
    try {
      phone = normalizePhoneE164(req.customerPhone);
    } catch {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "WhatsApp inválido.",
      };
    }

    const idempotencyKey = req.idempotencyKey?.trim() || null;
    if (idempotencyKey && (idempotencyKey.length < 16 || idempotencyKey.length > 128)) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Não foi possível concluir a solicitação. Atualize a página e tente novamente.",
      };
    }

    if (!pool) {
      return {
        success: false,
        errorCode: "DB_ERROR",
        errorMessage: "Não foi possível criar o agendamento agora. Tente novamente em instantes.",
      };
    }

    const databaseServiceId = await resolveServiceId(req.tenantId, req.serviceId);
    const databaseProfessionalId = await resolveProfessionalId(
      req.tenantId,
      req.professionalId
    );
    if (!databaseServiceId || !databaseProfessionalId || databaseProfessionalId === "any") {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Serviço ou profissional não encontrado.",
      };
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      if (idempotencyKey) {
        await client.query(
          `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
          [`manual-booking:${req.tenantId}:${idempotencyKey}`]
        );

        const { rows: existingRows } = await client.query(
          `SELECT a.*, p.name AS professional_name
             FROM appointments a
             JOIN professionals p ON p.id = a.professional_id
            WHERE a.tenant_id = $1 AND a.idempotency_key = $2
            LIMIT 1`,
          [req.tenantId, idempotencyKey]
        );

        if (existingRows[0]) {
          if (existingRows[0].status === "confirmed") {
            await client.query("COMMIT");
            return {
              success: true,
              data: existingRows[0] as Appointment,
              errorCode: "IDEMPOTENT_REPLAY",
            };
          }
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "DB_ERROR",
            errorMessage: "Esta solicitação ainda está em andamento. Aguarde um momento e atualize a página.",
          };
        }
      }

      await lockProfessionals(client, req.tenantId, [databaseProfessionalId]);

      await client.query(
        `UPDATE appointments
            SET status = 'expired', hold_expires_at = NULL, updated_at = NOW()
          WHERE tenant_id = $1 AND professional_id = $2
            AND status = 'hold' AND hold_expires_at <= NOW()`,
        [req.tenantId, databaseProfessionalId]
      );

      const tenant = await getTenantConfig(client, req.tenantId);
      if (!tenant) {
        await client.query("ROLLBACK");
        return { success: false, errorCode: "INVALID_DATA", errorMessage: "Estabelecimento não encontrado." };
      }
      if (!getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo").canBook) {
        await client.query("ROLLBACK");
        return {
          success: false,
          errorCode: "TENANT_UNAVAILABLE",
          errorMessage: "Este estabelecimento não está disponível.",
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

      const { rows: profRows } = await client.query(
        `SELECT id, name, is_active, has_custom_schedule
           FROM professionals
          WHERE id = $1 AND tenant_id = $2`,
        [databaseProfessionalId, req.tenantId]
      );
      const professional = profRows[0];

      if (!service?.is_active || !professional?.is_active) {
        await client.query("ROLLBACK");
        return {
          success: false,
          errorCode: "INVALID_DATA",
          errorMessage: "Serviço ou profissional indisponível.",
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
          errorMessage: "Este profissional não realiza o serviço.",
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
        enforceLeadWindow: false,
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
          errorMessage: "Horário já ocupado.",
        };
      }

      const { rows: customerRows } = await client.query(
        `INSERT INTO customers (tenant_id, name, phone, email, consent_messages)
         VALUES ($1,$2,$3,$4,false)
         ON CONFLICT (tenant_id, phone)
         DO UPDATE SET
           name = EXCLUDED.name,
           email = CASE WHEN customers.email IS NULL OR customers.email = '' THEN EXCLUDED.email ELSE customers.email END
         RETURNING id`,
        [req.tenantId, customerName, phone, req.customerEmail?.trim() || null]
      );

      const { rows } = await client.query(
        `INSERT INTO appointments (
           tenant_id, professional_id, service_id, customer_id,
           start_at, end_at, service_name, duration_minutes, price_cents,
           service_version, status, cancel_token, idempotency_key, notes, reminder_due_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'confirmed',$11,$12,$13,
                   CASE WHEN COALESCE((SELECT ts.whatsapp_reminders_enabled FROM tenant_settings ts WHERE ts.tenant_id=$14), false) THEN $5 - (GREATEST(1, LEAST(2, COALESCE((SELECT ts.reminder_hours FROM tenant_settings ts WHERE ts.tenant_id=$14), 2))) * INTERVAL '1 hour') ELSE NULL END)
         RETURNING *`,
        [
          req.tenantId,
          databaseProfessionalId,
          databaseServiceId,
          customerRows[0].id,
          startDate.toISOString(),
          validation.endDate.toISOString(),
          service.name,
          effectiveDuration,
          Number(linkRows[0].custom_price_cents ?? service.price_cents),
          service.version,
          newCancelToken(),
          idempotencyKey || newIdempotencyKey(),
          req.notes?.trim() || "manual-painel",
          req.tenantId,
        ]
      );

      await client.query(
        `INSERT INTO panel_notifications (tenant_id, appointment_id)
         VALUES ($1, $2)
         ON CONFLICT (tenant_id, appointment_id) DO NOTHING`,
        [req.tenantId, rows[0].id],
      );

      await client.query("COMMIT");
      return {
        success: true,
        data: { ...rows[0], professional_name: professional.name } as Appointment,
      };
    } catch (err: any) {
      await client.query("ROLLBACK").catch(() => {});
      if (err?.code === "23P01") {
        return {
          success: false,
          errorCode: "SLOT_TAKEN",
          errorMessage: "Horário já ocupado.",
        };
      }
      if (err?.code === "23505") {
        return {
          success: false,
          errorCode: "DB_ERROR",
          errorMessage: "Não foi possível concluir o agendamento. Atualize a agenda e tente novamente.",
        };
      }
      return {
        success: false,
        errorCode: "DB_ERROR",
        errorMessage: "Erro ao criar agendamento.",
      };
    } finally {
      client.release();
    }
  }

export async function updateStatus(
    tenantId: string,
    appointmentId: string,
    status: "confirmed" | "completed" | "no_show" | "cancelled"
  ): Promise<BookingResult<Appointment>> {
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        // Sempre adquirimos o advisory lock do profissional antes do row lock.
        // Isso evita o ciclo row-lock -> professional-lock vs professional-lock -> row-lock.
        const { rows: baseRows } = await client.query(
          `SELECT id, professional_id, status
             FROM appointments
            WHERE id = $1 AND tenant_id = $2`,
          [appointmentId, tenantId]
        );
        const current = baseRows[0];
        if (!current) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Agendamento não encontrado.",
          };
        }

        await lockProfessionals(client, tenantId, [current.professional_id]);

        const { rows: lockedAppointmentRows } = await client.query(
          `SELECT *
             FROM appointments
            WHERE id = $1 AND tenant_id = $2
            FOR UPDATE`,
          [appointmentId, tenantId]
        );
        const lockedAppointment = lockedAppointmentRows[0];

        if (!lockedAppointment) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Agendamento não encontrado.",
          };
        }

        if (lockedAppointment.status !== current.status) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "DB_ERROR",
            errorMessage: "Este agendamento foi atualizado. Atualize a página para ver os dados mais recentes. Atualize a agenda.",
          };
        }

        if (
          status === "confirmed" &&
          !["hold", "confirmed"].includes(lockedAppointment.status)
        ) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Somente uma reserva ativa pode ser confirmada.",
          };
        }

        if (
          ["completed", "no_show"].includes(status) &&
          lockedAppointment.status !== "confirmed"
        ) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "O agendamento precisa estar confirmado antes dessa alteração.",
          };
        }

        if (
          status === "cancelled" &&
          !["hold", "confirmed"].includes(lockedAppointment.status)
        ) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Este agendamento não pode mais ser cancelado.",
          };
        }

        if (
          status === "confirmed" &&
          lockedAppointment.status === "hold" &&
          lockedAppointment.hold_expires_at &&
          new Date(lockedAppointment.hold_expires_at) <= new Date()
        ) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "HOLD_EXPIRED",
            errorMessage: "A reserva temporária expirou.",
          };
        }

        if (status === "confirmed") {
          const { rows: conflictRows } = await client.query(
            `SELECT id
               FROM appointments
              WHERE tenant_id = $1 AND professional_id = $2
                AND id <> $3
                AND status IN ('hold','confirmed')
                AND (status <> 'hold' OR hold_expires_at > NOW())
                AND tstzrange(start_at,end_at,'[)') && (
                  SELECT tstzrange(start_at,end_at,'[)')
                    FROM appointments
                   WHERE id = $3
                )
              LIMIT 1`,
            [tenantId, current.professional_id, appointmentId]
          );
          if (conflictRows[0]) {
            await client.query("ROLLBACK");
            return {
              success: false,
              errorCode: "SLOT_TAKEN",
              errorMessage: "Não é possível confirmar: o horário está ocupado.",
            };
          }
        }

        const { rows } = await client.query(
          `UPDATE appointments
              SET status = $1::text,
                  hold_expires_at = CASE WHEN $1::text = 'confirmed' THEN NULL ELSE hold_expires_at END,
                  post_service_due_at = CASE
                    WHEN $1::text = 'completed'
                      AND EXISTS (
                        SELECT 1 FROM tenant_settings ts
                         WHERE ts.tenant_id = $3::uuid
                           AND ts.post_service_message_enabled = true
                      )
                    THEN NOW() + COALESCE((
                      SELECT ts.post_service_delay_hours
                        FROM tenant_settings ts
                       WHERE ts.tenant_id = $3::uuid
                    ), 24) * INTERVAL '1 hour'
                    WHEN $1::text <> 'completed' THEN NULL
                    ELSE post_service_due_at
                  END,
                  post_service_sent = CASE WHEN $1::text = 'completed' THEN false ELSE post_service_sent END,
                  post_service_sent_at = CASE WHEN $1::text = 'completed' THEN NULL ELSE post_service_sent_at END,
                  post_service_lock_at = CASE WHEN $1::text = 'completed' THEN NULL ELSE post_service_lock_at END,
                  updated_at = NOW()
            WHERE id = $2::uuid AND tenant_id = $3::uuid
            RETURNING *`,
          [status, appointmentId, tenantId]
        );

        await client.query("COMMIT");
        return { success: true, data: rows[0] as Appointment };
      } catch (err: any) {
        await client.query("ROLLBACK").catch(() => {});
        console.error("[booking-engine:update-status]", {
          code: err?.code,
          constraint: err?.constraint,
          message: err?.message,
          appointmentId,
          tenantId,
          status,
        });
        if (err?.code === "23P01") {
          return {
            success: false,
            errorCode: "SLOT_TAKEN",
            errorMessage: "Não é possível confirmar: o horário está ocupado.",
          };
        }
        return {
          success: false,
          errorCode: "DB_ERROR",
          errorMessage:
            err?.code === "42703"
              ? "O banco ainda não possui todos os campos necessários. Reinicie o app com as migrações atualizadas."
              : err?.code === "23514"
                ? "O agendamento viola uma regra de integridade. Atualize a agenda e tente novamente."
                : "Erro ao atualizar o status.",
        };
      } finally {
        client.release();
      }
    }

    const appointment = db.appointments.find(
      (a) => a.id === appointmentId && a.tenant_id === tenantId
    );
    if (!appointment) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Agendamento não encontrado.",
      };
    }

    if (status === "confirmed") {
      const conflict = db.appointments.find(
        (a) =>
          a.id !== appointment.id &&
          a.tenant_id === tenantId &&
          a.professional_id === appointment.professional_id &&
          a.status === "confirmed" &&
          new Date(appointment.start_at) < new Date(a.end_at) &&
          new Date(appointment.end_at) > new Date(a.start_at)
      );
      if (conflict) {
        return {
          success: false,
          errorCode: "SLOT_TAKEN",
          errorMessage: "Não é possível confirmar: o horário está ocupado.",
        };
      }
    }

    appointment.status = status;
    // updateStatus não aceita voltar para hold, portanto toda transição por
    // este caminho encerra qualquer validade temporária remanescente.
    appointment.hold_expires_at = undefined;
    appointment.updated_at = new Date().toISOString();
    return { success: true, data: appointment };
  }

export async function deleteAppointment(
    tenantId: string,
    appointmentId: string,
    actorId: string
  ): Promise<BookingResult<Appointment>> {
    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const { rows: baseRows } = await client.query(
          `SELECT id, professional_id
             FROM appointments
            WHERE id = $1 AND tenant_id = $2`,
          [appointmentId, tenantId]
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
          `SELECT *
             FROM appointments
            WHERE id = $1 AND tenant_id = $2
            FOR UPDATE`,
          [appointmentId, tenantId]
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

        await client.query(
          `INSERT INTO audit_log
             (tenant_id, actor_id, actor_type, action, entity_type, entity_id, previous_state, new_state)
           VALUES ($1,$2,'user','delete','appointment',$3,$4,NULL)`,
          [tenantId, actorId, appointmentId, JSON.stringify(appointment)]
        );

        await client.query(
          `DELETE FROM appointments
            WHERE id = $1 AND tenant_id = $2`,
          [appointmentId, tenantId]
        );

        await client.query("COMMIT");
        return { success: true, data: appointment as Appointment };
      } catch (err: any) {
        await client.query("ROLLBACK").catch(() => {});
        return {
          success: false,
          errorCode: "DB_ERROR",
          errorMessage: err?.code === "23503"
            ? "O agendamento não pode ser excluído porque possui dependências."
            : "Não foi possível excluir o agendamento.",
        };
      } finally {
        client.release();
      }
    }

    const index = db.appointments.findIndex(
      (a) => a.id === appointmentId && a.tenant_id === tenantId
    );
    if (index < 0) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Agendamento não encontrado.",
      };
    }
    const [appointment] = db.appointments.splice(index, 1);
    return { success: true, data: appointment };
  }
