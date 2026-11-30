import { redisConnection, withWhatsAppInstanceSlot } from "../queue";
import { commitQuota, processWhatsAppJob, releaseQuota } from "../messages";
import { getTenantWhatsappCredentials, statusInstancia, configurarWebhook } from "../../lib/whatsapp";
import { pool } from "../../lib/db";
import { reconcileBillingSubscriptions, runBillingMaintenance } from "../../lib/billing";
import { getAccessState } from "../../lib/billing-access";
import { renderTemplate } from "../../lib/whatsapp-template";
import { sendBillingLifecycleEmail, type BillingLifecycleEmailType } from "../../lib/email";
import { reconcileMercadoPagoClubPayments } from "../../lib/club-mercadopago-reconciliation";
import { processPaidAnalysisQueue } from "../../lib/ai-analysis-paid-worker";
import { reconcilePendingAnalysisPix } from "../../lib/ai-analysis-mp";
import { autoCompleteOverdueAppointments } from "../../lib/appointment-auto-completion";
import { enqueueWhatsApp, publishWhatsAppOutbox } from "../../lib/whatsapp-jobs";
import { decryptSecret } from "../../lib/secret-box";
import { syncChatbotKnowledge } from "../../lib/chatbot-ai";
import webpush from "web-push";

export function localDateKey(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function calendarDayAge(from: Date, now: Date, timeZone: string) {
  const fromKey = localDateKey(from, timeZone);
  const nowKey = localDateKey(now, timeZone);
  return Math.max(0, Math.round((new Date(`${nowKey}T00:00:00Z`).getTime() - new Date(`${fromKey}T00:00:00Z`).getTime()) / 86_400_000));
}

export async function scanBillingLifecycleEmails() {
  if (!pool) return;
  const { rows } = await pool.query(`
    SELECT t.id, t.slug, t.name AS tenant_name, t.trial_ends_at, t.subscription_canceled_at, t.paid_until, t.past_due_since, t.subscription_status, t.timezone,
           u.email, u.name AS owner_name
      FROM tenants t
      JOIN tenant_members m ON m.tenant_id=t.id AND m.role='owner' AND m.is_active=true
      JOIN account_users u ON u.id=m.user_id AND u.is_active=true AND u.email_verified=true
     WHERE u.email IS NOT NULL
       AND (t.trial_ends_at IS NOT NULL OR t.past_due_since IS NOT NULL)
     LIMIT 500
  `);

  const now = new Date();
  const candidates: Array<{ tenantId:string; type:BillingLifecycleEmailType; referenceAt:Date; email:string; name:string; tenantSlug:string; tenantName:string; }> = [];
  for (const row of rows) {
    const timeZone = row.timezone || "America/Sao_Paulo";
    if (row.trial_ends_at && !row.paid_until && (row.subscription_status === "trialing" || (row.subscription_status === "canceled" && row.subscription_canceled_at && new Date(row.subscription_canceled_at).getTime() >= new Date(row.trial_ends_at).getTime() - 36 * 60 * 60 * 1000))) {
      const trialEnd = new Date(row.trial_ends_at);
      const endKey = localDateKey(trialEnd, timeZone);
      const todayKey = localDateKey(now, timeZone);
      const daysRemaining = Math.max(0, Math.round((new Date(`${endKey}T00:00:00Z`).getTime() - new Date(`${todayKey}T00:00:00Z`).getTime()) / 86_400_000));
      if ([7, 3, 1, 0].includes(daysRemaining)) {
        const type = daysRemaining === 7 ? "trial_d7" : daysRemaining === 3 ? "trial_d3" : daysRemaining === 1 ? "trial_d1" : "trial_expired";
        candidates.push({ tenantId: row.id, type, referenceAt: trialEnd, email: row.email, name: row.owner_name, tenantSlug: row.slug, tenantName: row.tenant_name });
      }
    }
    if (row.past_due_since) {
      const age = calendarDayAge(new Date(row.past_due_since), now, timeZone);
      if ([0,3,6].includes(age)) candidates.push({ tenantId: row.id, type: `past_due_d${age}` as BillingLifecycleEmailType, referenceAt: new Date(row.past_due_since), email: row.email, name: row.owner_name, tenantSlug: row.slug, tenantName: row.tenant_name });
      if (age >= 7 && row.subscription_status === "suspended") candidates.push({ tenantId: row.id, type: "suspended", referenceAt: new Date(row.past_due_since), email: row.email, name: row.owner_name, tenantSlug: row.slug, tenantName: row.tenant_name });
    }
  }

  for (const candidate of candidates) {
    const key = `${candidate.type}:${candidate.referenceAt.toISOString().slice(0,10)}`;
    const inserted = await pool.query(`
      INSERT INTO billing_lifecycle_notifications (tenant_id,notification_key,notification_type,reference_at,recipient,status)
      VALUES ($1,$2,$3,$4,$5,'QUEUED')
      ON CONFLICT (tenant_id,notification_key) DO NOTHING
      RETURNING id
    `, [candidate.tenantId, key, candidate.type, candidate.referenceAt.toISOString(), candidate.email]);
    if (!inserted.rows[0]) continue;
    try {
      await sendBillingLifecycleEmail({ to: candidate.email, name: candidate.name, type: candidate.type, tenantSlug: candidate.tenantSlug, tenantName: candidate.tenantName });
      await pool.query(`UPDATE billing_lifecycle_notifications SET status='SENT',sent_at=NOW(),updated_at=NOW() WHERE id=$1`, [inserted.rows[0].id]);
    } catch (error) {
      await pool.query(`UPDATE billing_lifecycle_notifications SET status='FAILED',error_message=$2,updated_at=NOW() WHERE id=$1`, [inserted.rows[0].id, String((error as any)?.message || error).slice(0,500)]);
    }
  }
}

export async function cleanupWhatsAppInboundEvents() {
  if (!pool) return;
  await pool.query(`
    WITH expired AS (
      SELECT tenant_id, provider_message_id
        FROM whatsapp_inbound_events
       WHERE updated_at < NOW() - INTERVAL '180 days'
       ORDER BY updated_at
       LIMIT 5000
    )
    DELETE FROM whatsapp_inbound_events e
     USING expired
     WHERE e.tenant_id=expired.tenant_id
       AND e.provider_message_id=expired.provider_message_id
  `);
  await pool.query(`DELETE FROM whatsapp_provider_message_updates WHERE updated_at<NOW()-INTERVAL '180 days'`);
  await pool.query(`DELETE FROM whatsapp_job_outbox WHERE status IN ('sent','blocked_quota','skipped','failed','retrying') AND updated_at<NOW()-INTERVAL '180 days'`);
  await pool.query(`DELETE FROM whatsapp_quota_reservations WHERE status IN ('committed','released') AND updated_at<NOW()-INTERVAL '180 days'`);
}

export async function maintainChatbotMemory() {
  if (!pool) return;
  await pool.query(`DELETE FROM chatbot_messages m USING chatbot_conversations c,chatbot_settings s
    WHERE m.tenant_id=c.tenant_id AND m.conversation_id=c.id AND s.tenant_id=c.tenant_id
      AND c.tenant_id=m.tenant_id
      AND c.last_interaction_at<NOW()-(s.memory_retention_days * INTERVAL '1 day')`);
  await pool.query(`DELETE FROM chatbot_conversations c USING chatbot_settings s
    WHERE c.tenant_id=s.tenant_id AND c.last_interaction_at<NOW()-(s.memory_retention_days * INTERVAL '1 day')`);
}

export async function syncChatbotKnowledgeBatch() {
  if (!pool) return;
  const { rows } = await pool.query(`SELECT tenant_id,updated_at::text AS updated_at FROM chatbot_settings
    WHERE enabled=true
      AND (knowledge_synced_at IS NULL OR knowledge_synced_at < updated_at
        OR knowledge_synced_at < NOW()-INTERVAL '15 minutes')
      AND (knowledge_attempted_at IS NULL OR knowledge_attempted_at < NOW()-INTERVAL '2 minutes')
    ORDER BY (knowledge_synced_at IS NULL OR knowledge_synced_at < updated_at) DESC,
      knowledge_attempted_at NULLS FIRST, updated_at, tenant_id
    LIMIT 50`);
  for (const row of rows) {
    try {
      await pool.query(`UPDATE chatbot_settings SET knowledge_attempted_at=NOW() WHERE tenant_id=$1 AND enabled=true`, [row.tenant_id]);
      await syncChatbotKnowledge(row.tenant_id);
      await pool.query(`UPDATE chatbot_settings SET knowledge_synced_at=NOW() WHERE tenant_id=$1 AND enabled=true AND updated_at=$2::timestamptz`, [row.tenant_id,row.updated_at]);
    }
    catch (error) { console.error("[chatbot knowledge sync]", { tenantId: row.tenant_id, error: String((error as any)?.message || error) }); }
  }
}

export async function repairSentAppointmentFlags() {
  if (!pool) return;
  const { rows } = await pool.query(
    `SELECT o.id,o.tenant_id,o.job_kind,o.payload,o.completed_at
       FROM whatsapp_job_outbox o
       JOIN appointments a ON a.id=(o.payload->>'appointmentId')::uuid AND a.tenant_id=o.tenant_id
      WHERE o.status='sent' AND o.completed_at>NOW()-INTERVAL '7 days'
        AND o.payload ? 'appointmentId'
        AND ((o.job_kind='confirmation' AND a.whatsapp_confirmation_sent=false)
          OR (o.job_kind='reminder' AND a.reminder_sent=false)
          OR (o.job_kind='reminder_24h' AND a.reminder_24h_sent=false)
          OR (o.job_kind='post_service' AND a.post_service_sent=false))
      ORDER BY o.completed_at DESC
      LIMIT 200`
  );
  for (const row of rows) {
    const appointmentId = (row.payload as any)?.appointmentId;
    if (!appointmentId) continue;
    if (row.job_kind === "confirmation") {
      await pool.query(`UPDATE appointments SET whatsapp_confirmation_sent=true,whatsapp_confirmation_sent_at=COALESCE(whatsapp_confirmation_sent_at,$3),whatsapp_confirmation_lock_at=NULL,whatsapp_last_error=NULL WHERE id=$1 AND tenant_id=$2 AND whatsapp_confirmation_sent=false`, [appointmentId,row.tenant_id,row.completed_at]);
    } else if (row.job_kind === "reminder") {
      await pool.query(`UPDATE appointments SET reminder_sent=true,reminder_sent_at=COALESCE(reminder_sent_at,$3),last_reminder_status='SENT',reminder_response_status=COALESCE(reminder_response_status,'PENDING'),reminder_lock_at=NULL,whatsapp_last_error=NULL WHERE id=$1 AND tenant_id=$2 AND reminder_sent=false`, [appointmentId,row.tenant_id,row.completed_at]);
    } else if (row.job_kind === "reminder_24h") {
      await pool.query(`UPDATE appointments SET reminder_24h_sent=true,reminder_24h_sent_at=COALESCE(reminder_24h_sent_at,$3),reminder_response_status=COALESCE(reminder_response_status,'PENDING'),reminder_24h_lock_at=NULL,whatsapp_last_error=NULL WHERE id=$1 AND tenant_id=$2 AND reminder_24h_sent=false`, [appointmentId,row.tenant_id,row.completed_at]);
    } else if (row.job_kind === "post_service") {
      await pool.query(`UPDATE appointments SET post_service_sent=true,post_service_sent_at=COALESCE(post_service_sent_at,$3),post_service_lock_at=NULL,whatsapp_last_error=NULL WHERE id=$1 AND tenant_id=$2 AND post_service_sent=false`, [appointmentId,row.tenant_id,row.completed_at]);
    }
  }
}

export async function repairQuotaReservations() {
  if (!pool) return;
  const { rows } = await pool.query(
    `SELECT r.reservation_key,r.cycle_id,o.status
       FROM whatsapp_quota_reservations r
       JOIN whatsapp_job_outbox o ON o.id::text=r.reservation_key
      WHERE r.status='reserved' AND o.status IN ('sent','blocked_billing','blocked_quota','skipped','failed')
      ORDER BY r.updated_at
      LIMIT 100`
  );
  for (const row of rows) {
    if (row.status === "sent") await commitQuota(row.cycle_id, row.reservation_key);
    else await releaseQuota(row.cycle_id, row.reservation_key);
  }
}

