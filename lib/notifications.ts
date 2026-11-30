import { db, pool } from "./db";
import { NotificationChannel, NotificationLog, PLAN_LIMITS } from "./types";
import { formatBRL } from "./utils";

interface SendNotificationParams {
  tenantId: string;
  appointmentId?: string;
  channel: NotificationChannel;
  template: "confirmation" | "reminder_24h" | "reminder_2h" | "cancellation" | "reschedule";
  recipient: string; // phone or email
  payload: {
    customerName: string;
    serviceName: string;
    professionalName: string;
    dateTimeFormatted: string;
    manageUrl?: string;
    priceCents?: number;
    establishmentName: string;
  };
}

export async function sendNotification(params: SendNotificationParams): Promise<{ success: boolean; error?: string }> {
  const { tenantId, appointmentId, channel, template, recipient, payload } = params;
  let tenant: any;
  let sentThisMonth = 0;
  if (pool) {
    const { rows: tenantRows } = await pool.query(`SELECT id, plan, name, timezone FROM tenants WHERE id = $1`, [tenantId]);
    tenant = tenantRows[0];
    if (!tenant) return { success: false, error: "Tenant não encontrado" };
    if (channel === "whatsapp") {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS count FROM notifications
          WHERE tenant_id = $1 AND channel = 'whatsapp' AND status = 'sent'
            AND created_at >= date_trunc('month', NOW())`,
        [tenantId]
      );
      sentThisMonth = rows[0]?.count || 0;
    }
  } else {
    tenant = db.tenants.find((t) => t.id === tenantId);
    if (!tenant) return { success: false, error: "Tenant não encontrado" };
    if (channel === "whatsapp") {
      const currentMonth = new Date().toISOString().slice(0, 7);
      sentThisMonth = db.notifications.filter((n) => n.tenant_id === tenantId && n.channel === "whatsapp" && n.status === "sent" && n.created_at.startsWith(currentMonth)).length;
    }
  }

  if (channel === "whatsapp") {
    const planConfig = PLAN_LIMITS[tenant.plan as keyof typeof PLAN_LIMITS];
    if (sentThisMonth >= planConfig.monthlyWhatsAppQuota) {
      console.warn(`[Notificação] Cota de WhatsApp atingida para o plano ${tenant.plan} (${sentThisMonth}/${planConfig.monthlyWhatsAppQuota})`);
    }
  }

  // Construct message content
  let messageContent = "";
  if (template === "confirmation") {
    messageContent = `Olá ${payload.customerName}! Seu agendamento na *${payload.establishmentName}* está confirmado!\n\n` +
      `📌 *Serviço:* ${payload.serviceName}\n` +
      `💈 *Profissional:* ${payload.professionalName}\n` +
      `📅 *Data/Hora:* ${payload.dateTimeFormatted}\n` +
      (payload.priceCents ? `💰 *Valor:* ${formatBRL(payload.priceCents)}\n` : "") +
      `\n🔗 Para remarcar ou cancelar sem custo, acesse:\n${payload.manageUrl}`;
  } else if (template === "cancellation") {
    messageContent = `Olá ${payload.customerName}, confirmamos o cancelamento do seu agendamento de *${payload.serviceName}* na *${payload.establishmentName}* agendado para ${payload.dateTimeFormatted}.`;
  } else if (template === "reminder_24h") {
    messageContent = `Olá ${payload.customerName}! Lembramos do seu horário amanhã na *${payload.establishmentName}*:\n\n` +
      `⏰ ${payload.dateTimeFormatted} - ${payload.serviceName} com ${payload.professionalName}.\n` +
      `\n🔗 Precisa alterar? Acesse:\n${payload.manageUrl}`;
  } else if (template === "reschedule") {
    messageContent = `Olá ${payload.customerName}! Seu agendamento na *${payload.establishmentName}* foi remarcado.\n\n` +
      `📌 *Serviço:* ${payload.serviceName}\n` +
      `💈 *Profissional:* ${payload.professionalName}\n` +
      `📅 *Nova data/hora:* ${payload.dateTimeFormatted}\n` +
      (payload.priceCents ? `💰 *Valor:* ${formatBRL(payload.priceCents)}\n` : "") +
      (payload.manageUrl ? `\n🔗 Gerencie seu agendamento:\n${payload.manageUrl}` : "");
  }

  // Record log
  const log: NotificationLog = {
    id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    tenant_id: tenantId,
    appointment_id: appointmentId,
    channel,
    template,
    recipient,
    payload: { ...payload, messageContent },
    status: "queued",
    sent_at: undefined,
    created_at: new Date().toISOString(),
  };

  if (pool) {
    await pool.query(
      `INSERT INTO notifications
         (tenant_id, appointment_id, channel, template, recipient, payload, status, sent_at)
       VALUES ($1,$2,$3,$4,$5,$6,'queued',NULL)`,
      [tenantId, appointmentId || null, channel, template, recipient, JSON.stringify(log.payload)]
    );
  } else {
    db.notifications.push(log);
  }
  console.log(`[Notification Queue][${channel.toUpperCase()}] Recipient queued: ${recipient}`);

  return { success: true };
}
