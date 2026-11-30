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

export async function confirmBooking(req: ConfirmRequest): Promise<BookingResult<Appointment>> {
    const customerName = String(req.customerName || "").trim();
    if (customerName.length < 2 || customerName.length > 120) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Informe um nome válido.",
      };
    }

    let phoneE164: string;
    try {
      phoneE164 = normalizeWhatsAppPhone(req.customerPhone);
    } catch {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "WhatsApp inválido.",
      };
    }

    if (pool) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        if (req.idempotencyKey) {
          const key = req.idempotencyKey.trim();
          if (key.length < 8 || key.length > 128) {
            await client.query("ROLLBACK");
            return {
              success: false,
              errorCode: "INVALID_DATA",
              errorMessage: "Não foi possível concluir a solicitação. Atualize a página e tente novamente.",
            };
          }

          await client.query(
            `SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
            [`idempotency:${req.tenantId}:${key}`]
          );

          const { rows } = await client.query(
            `SELECT a.*, p.name AS professional_name
               FROM appointments a
               JOIN professionals p ON p.id = a.professional_id
              WHERE a.tenant_id = $1 AND a.idempotency_key = $2
              LIMIT 1`,
            [req.tenantId, key]
          );

          if (rows[0]) {
            if (rows[0].status === "confirmed") {
              await client.query("COMMIT");
              return {
                success: true,
                data: rows[0] as Appointment,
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

        // Descobrimos o profissional sem bloquear a linha. O lock da agenda
        // precisa vir antes do FOR UPDATE, como em cancelamento, mudança de
        // status e reagendamento; inverter a ordem abre um ciclo de deadlock.
        const { rows: baseHoldRows } = await client.query(
          `SELECT professional_id
             FROM appointments
            WHERE id = $1 AND tenant_id = $2`,
          [req.holdId, req.tenantId]
        );
        const baseHold = baseHoldRows[0];
        if (!baseHold) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Reserva temporária não encontrada.",
          };
        }

        await lockProfessionals(client, req.tenantId, [baseHold.professional_id]);

        const { rows: holdRows } = await client.query(
          `SELECT a.*, p.name AS professional_name, p.is_active AS professional_is_active,
                  t.slug, t.name AS tenant_name, t.timezone, t.plan, t.subscription_status,
                  t.asaas_subscription_id, t.trial_ends_at, t.paid_until, t.promotional_access_until, t.past_due_since, t.current_period_end,
                  ts.online_booking_enabled, ts.collect_customer_email, ts.require_customer_email,
                  ts.whatsapp_reminders_enabled, ts.reminder_hours AS settings_reminder_hours,
                  s.is_active AS service_is_active,
                  s.version AS current_service_version,
                  c.consent_messages AS previous_consent
             FROM appointments a
             JOIN professionals p ON p.id = a.professional_id
             JOIN tenants t ON t.id = a.tenant_id
             JOIN services s ON s.id = a.service_id AND s.tenant_id = a.tenant_id
             LEFT JOIN tenant_settings ts ON ts.tenant_id = a.tenant_id
             LEFT JOIN customers c ON c.id = a.customer_id
            WHERE a.id = $1 AND a.tenant_id = $2
            FOR UPDATE OF a`,
          [req.holdId, req.tenantId]
        );
        const hold = holdRows[0];

        if (!hold) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Reserva temporária não encontrada.",
          };
        }

        if (hold.status === "confirmed") {
          await client.query("COMMIT");
          return {
            success: true,
            data: hold as Appointment,
            errorCode: "IDEMPOTENT_REPLAY",
          };
        }

        if (hold.status !== "hold") {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "Esta reserva não está mais ativa.",
          };
        }

        // O hold é apenas uma reserva temporária; a confirmação deve refletir
        // o estado atual do estabelecimento e do catálogo.
        const confirmSettings = effectiveSettings(hold.plan, {
          tenant_id: req.tenantId,
          online_booking_enabled: hold.online_booking_enabled,
          collect_customer_email: hold.collect_customer_email,
          require_customer_email: hold.require_customer_email,
          whatsapp_reminders_enabled: hold.whatsapp_reminders_enabled,
          reminder_hours: hold.settings_reminder_hours,
        });
        if (!confirmSettings.online_booking_enabled) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "TENANT_UNAVAILABLE", errorMessage: "O agendamento online está desativado por este estabelecimento." };
        }
        if (confirmSettings.require_customer_email && !req.customerEmail?.trim()) {
          await client.query("ROLLBACK");
          return { success: false, errorCode: "INVALID_DATA", errorMessage: "Informe seu e-mail para concluir o agendamento." };
        }
        if (!confirmSettings.collect_customer_email) {
          req.customerEmail = undefined;
        }

        if (!getAccessState(hold, new Date(), hold.timezone || "America/Sao_Paulo").canBook) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "TENANT_UNAVAILABLE",
            errorMessage: "Este estabelecimento não está disponível para novos agendamentos.",
          };
        }

        if (!hold.professional_is_active) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "O profissional desta reserva não está mais disponível.",
          };
        }

        if (!hold.service_is_active) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "INVALID_DATA",
            errorMessage: "O serviço desta reserva não está mais disponível.",
          };
        }

        if (Number(hold.current_service_version) !== Number(hold.service_version)) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "VERSION_MISMATCH",
            errorMessage: "O serviço foi atualizado enquanto a reserva estava em aberto. Escolha o horário novamente.",
          };
        }

        if (hold.hold_expires_at && new Date(hold.hold_expires_at) <= new Date()) {
          await client.query(
            `UPDATE appointments
                SET status = 'expired', hold_expires_at = NULL, updated_at = NOW()
              WHERE id = $1`,
            [req.holdId]
          );
          await client.query("COMMIT");
          return {
            success: false,
            errorCode: "HOLD_EXPIRED",
            errorMessage: `O tempo de ${HOLD_MINUTES} minutos para preenchimento dos dados expirou.`,
          };
        }

        const { rows: priorCustomerRows } = await client.query(
          `SELECT consent_messages FROM customers WHERE tenant_id = $1 AND phone = $2 FOR UPDATE`,
          [req.tenantId, phoneE164]
        );
        const priorConsent = priorCustomerRows[0]?.consent_messages == null
          ? null
          : Boolean(priorCustomerRows[0].consent_messages);

        const { rows: customerRows } = await client.query(
          `INSERT INTO customers (tenant_id, name, phone, email, consent_messages)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (tenant_id, phone)
           DO UPDATE SET
             name = EXCLUDED.name,
             email = CASE WHEN customers.email IS NULL OR customers.email = '' THEN EXCLUDED.email ELSE customers.email END,
             consent_messages = EXCLUDED.consent_messages
           RETURNING id, tenant_id, name, phone, email, consent_messages, created_at`,
          [
            req.tenantId,
            customerName,
            phoneE164,
            req.customerEmail?.trim() || null,
            Boolean(req.consentMessages),
          ]
        );
        const customer = customerRows[0] as Customer;

        const { rows: updatedRows } = await client.query(
          `UPDATE appointments
              SET customer_id = $2,
                  status = 'confirmed',
                  hold_expires_at = NULL,
                  idempotency_key = $3,
                   reminder_enabled = $6::boolean,
                   reminder_offset_minutes = $7::integer,
                   reminder_channel = CASE WHEN $5::boolean AND $8::boolean THEN 'whatsapp' ELSE 'calendar' END,
                   reminder_due_at = CASE WHEN $5::boolean AND $6::boolean AND $8::boolean
                     THEN start_at - ($7::integer * INTERVAL '1 minute') ELSE NULL END,
                  updated_at = NOW()
            WHERE id = $1 AND tenant_id = $4 AND status = 'hold'
            RETURNING *`,
          [req.holdId, customer.id, req.idempotencyKey?.trim() || null, req.tenantId,
            confirmSettings.whatsapp_reminders_enabled,
            req.reminderEnabled ?? true, req.reminderOffsetMinutes ?? confirmSettings.reminder_hours * 60,
            Boolean(req.consentMessages)]
        );

        if (!updatedRows[0]) {
          await client.query("ROLLBACK");
          return {
            success: false,
            errorCode: "SLOT_TAKEN",
            errorMessage: "Esta reserva acabou de ser processada. Atualize a página e tente novamente.",
          };
        }

        await recordCustomerMessageConsent(client, {
          tenantId: req.tenantId,
          customerId: customer.id,
          actorId: "public-booking",
          actorType: "system",
          consented: Boolean(req.consentMessages),
          previous: priorConsent,
          source: "public_booking",
          noticeVersion: "public-booking-whatsapp-v1",
          context: { appointment_id: String(updatedRows[0].id) },
        });

        // Club credits and appointment confirmation MUST commit or rollback together.
        // This optional entitlement is intentionally NOT exposed by the public booking API.
        if (req.clubEntitlement) {
          if (req.clubEntitlement.verifiedCustomerId !== customer.id) {
            throw new Error("Club entitlement customer does not match booking customer");
          }
          await reserveClubCreditForBookingTx(client, {
            tenantId: req.tenantId,
            appointmentId: updatedRows[0].id,
            customerId: customer.id,
            subscriptionId: req.clubEntitlement.subscriptionId,
            benefitId: req.clubEntitlement.benefitId,
          });
        }

        await client.query(
          `INSERT INTO panel_notifications (tenant_id, appointment_id)
           VALUES ($1, $2)
           ON CONFLICT (tenant_id, appointment_id) DO NOTHING`,
          [req.tenantId, updatedRows[0].id],
        );

        await client.query("COMMIT");

        const appointment = {
          ...updatedRows[0],
          customer_name: customer.name,
          customer_phone: customer.phone,
          customer_email: customer.email,
          professional_name: hold.professional_name,
        } as Appointment;

        const start = new Date(appointment.start_at);
        const dateTimeFormatted = start.toLocaleString("pt-BR", {
          timeZone: hold.timezone || "America/Sao_Paulo",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
        const manageUrl = `${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/${hold.slug}/meu-agendamento/${appointment.cancel_token}`;

        if (Boolean(req.consentMessages)) {
          enqueueWhatsApp("confirmation", { tenantId: req.tenantId, appointmentId: appointment.id, kind: "confirmation", priority: 1, customerName: customer.name }, { priority: 1, jobId: `confirmation-${appointment.id}` }).catch(console.error);
        }

        if (customer.email) {
          sendNotification({
            tenantId: req.tenantId,
            appointmentId: appointment.id,
            channel: "email",
            template: "confirmation",
            recipient: customer.email,
            payload: {
              customerName: customer.name,
              serviceName: appointment.service_name,
              professionalName: hold.professional_name || "Profissional",
              dateTimeFormatted,
              priceCents: appointment.price_cents,
              establishmentName: hold.tenant_name,
              manageUrl,
            },
          }).catch(console.error);
        }

        return { success: true, data: appointment };
      } catch (err: any) {
        await client.query("ROLLBACK").catch(() => {});
        if (err?.code === "23505") {
          return {
            success: false,
            errorCode: "DB_ERROR",
            errorMessage: "Esta operação já foi processada. Atualize a página e tente novamente.",
          };
        }
        return {
          success: false,
          errorCode: "DB_ERROR",
          errorMessage: "Falha ao confirmar agendamento.",
        };
      } finally {
        client.release();
      }
    }

    if (req.idempotencyKey) {
      const existing = db.appointments.find(
        (a) => a.tenant_id === req.tenantId && a.idempotency_key === req.idempotencyKey
      );
      if (existing?.status === "confirmed") {
        return { success: true, data: existing, errorCode: "IDEMPOTENT_REPLAY" };
      }
    }

    const hold = db.appointments.find(
      (a) => a.id === req.holdId && a.tenant_id === req.tenantId
    );
    if (!hold) {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Reserva temporária não encontrada.",
      };
    }
    if (hold.status === "confirmed") {
      return { success: true, data: hold, errorCode: "IDEMPOTENT_REPLAY" };
    }
    if (hold.status !== "hold") {
      return {
        success: false,
        errorCode: "INVALID_DATA",
        errorMessage: "Esta reserva não está mais ativa.",
      };
    }
    const memoryTenant = db.tenants.find((t) => t.id === req.tenantId);
    const memorySettings = effectiveSettings(memoryTenant?.plan || "essencial", (db as any).tenantSettings?.find((s: any) => s.tenant_id === req.tenantId));
    if (!memorySettings.online_booking_enabled) return { success: false, errorCode: "TENANT_UNAVAILABLE", errorMessage: "O agendamento online está desativado por este estabelecimento." };
    if (memorySettings.require_customer_email && !req.customerEmail?.trim()) return { success: false, errorCode: "INVALID_DATA", errorMessage: "Informe seu e-mail para concluir o agendamento." };
    if (!memorySettings.collect_customer_email) req.customerEmail = undefined;

    if (hold.hold_expires_at && new Date(hold.hold_expires_at) <= new Date()) {
      hold.status = "expired";
      hold.hold_expires_at = undefined;
      return {
        success: false,
        errorCode: "HOLD_EXPIRED",
        errorMessage: `O tempo de ${HOLD_MINUTES} minutos para preenchimento dos dados expirou.`,
      };
    }

    let customer = db.customers.find(
      (c) => c.tenant_id === req.tenantId && c.phone === phoneE164
    );
    if (!customer) {
      customer = {
        id: `cust-${Date.now()}-${randomBytes(5).toString("hex")}`,
        tenant_id: req.tenantId,
        name: customerName,
        phone: phoneE164,
        email: req.customerEmail?.trim(),
        consent_messages: Boolean(req.consentMessages),
        created_at: new Date().toISOString(),
      };
      db.customers.push(customer);
    } else {
      customer.name = customerName;
      customer.email = req.customerEmail?.trim() || customer.email;
      customer.consent_messages = Boolean(req.consentMessages);
    }

    hold.customer_id = customer.id;
    hold.customer_name = customer.name;
    hold.customer_phone = customer.phone;
    hold.customer_email = customer.email;
    hold.status = "confirmed";
    hold.reminder_enabled = req.reminderEnabled ?? true;
    hold.reminder_offset_minutes = req.reminderOffsetMinutes ?? memorySettings.reminder_hours * 60;
    hold.reminder_channel = req.consentMessages && memorySettings.whatsapp_reminders_enabled ? "whatsapp" : "calendar";
    hold.hold_expires_at = undefined;
    hold.idempotency_key = req.idempotencyKey;
    hold.updated_at = new Date().toISOString();
    db.panelNotifications.push({
      id: hold.id,
      tenant_id: req.tenantId,
      appointment_id: hold.id,
      created_at: hold.updated_at,
      read_at: null,
    });

    const tenant = db.tenants.find((t) => t.id === req.tenantId);
    const start = new Date(hold.start_at);
    const dateTimeFormatted = start.toLocaleString("pt-BR", {
      timeZone: tenant?.timezone || "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    const manageUrl = `${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/${tenant?.slug}/meu-agendamento/${hold.cancel_token}`;

    if (req.consentMessages) {
          enqueueWhatsApp("confirmation", { tenantId: req.tenantId, appointmentId: hold.id, kind: "confirmation", priority: 1, customerName: customer.name }, { priority: 1, jobId: `confirmation-${hold.id}` }).catch(console.error);
    }

    return { success: true, data: hold };
  }
