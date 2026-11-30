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

export async function getTenantBillingAccess(tenantId: string) {
  if (!pool) return null;
  const { rows } = await pool.query(
    `SELECT id, timezone, subscription_status, trial_ends_at, paid_until, promotional_access_until, past_due_since, current_period_end, asaas_subscription_id
       FROM tenants WHERE id = $1`,
    [tenantId]
  );
  const tenant = rows[0];
  return tenant ? getAccessState(tenant, new Date(), tenant.timezone || "America/Sao_Paulo") : null;
}

export async function canSendWhatsApp(tenantId: string) {
  const access = await getTenantBillingAccess(tenantId);
  return Boolean(access?.canSendWhatsApp);
}

export async function reconcileStatuses() {
  if (!pool) return;
  // Connection webhooks are the primary signal. Poll only disconnected or
  // stale instances and repair their webhook less often than every minute.
  const {rows}=await pool.query(`
    SELECT id,whatsapp_instance_name,whatsapp_status,whatsapp_status_updated_at,whatsapp_webhook_updated_at
      FROM tenants
     WHERE whatsapp_instance_name IS NOT NULL
       AND (whatsapp_webhook_updated_at IS NULL OR whatsapp_webhook_updated_at < NOW()-INTERVAL '1 day'
         OR (whatsapp_status <> 'CONECTADO' AND (whatsapp_status_updated_at IS NULL OR whatsapp_status_updated_at < NOW()-INTERVAL '10 minutes')))
     ORDER BY whatsapp_webhook_updated_at NULLS FIRST,whatsapp_status_updated_at NULLS FIRST
     LIMIT 100`);
  for(const t of rows){
    try{
      const c=await getTenantWhatsappCredentials(t.id);
      if(!c)continue;
      const staleStatus = !t.whatsapp_status_updated_at || new Date(t.whatsapp_status_updated_at).getTime() < Date.now()-10*60_000;
      if (t.whatsapp_status !== "CONECTADO" && staleStatus) {
        const state=await statusInstancia(c.instanceName,c.instanceToken);
        const raw=state?.instance?.state||state?.state||"close";
        const mapped=raw==="open"?"CONECTADO":raw==="connecting"?"AGUARDANDO_CONEXAO":"DESCONECTADO";
        await pool.query(`UPDATE tenants SET whatsapp_status=$2::varchar,whatsapp_status_updated_at=NOW() WHERE id=$1`,[t.id,mapped]);
      }
      const staleWebhook = !t.whatsapp_webhook_updated_at || new Date(t.whatsapp_webhook_updated_at).getTime() < Date.now()-24*60*60_000;
      if (staleWebhook) await configurarWebhook(c.instanceName,c.instanceToken);
    }catch(e){console.error(`[reconcile] ${t.id}`,e)}
  }
}



export async function scanReengagement() {
  if (!pool) return;
  await pool.query(
    `INSERT INTO whatsapp_reengagement_settings (tenant_id, enabled)
     SELECT id, false FROM tenants
     ON CONFLICT (tenant_id) DO NOTHING`
  );
  const { rows } = await pool.query(`
    WITH settings AS (
      SELECT wr.tenant_id, wr.inactive_days, wr.cooldown_days,
             COALESCE(wmt.template, wr.message_template,
               'Olá {{nome}}! 😊 Já faz {{dias}} dias desde seu último {{servico}} na *{{estabelecimento}}*.\n\nGostaria de agendar novamente?\n{{link}}'
             ) AS message_template
      FROM whatsapp_reengagement_settings wr
      JOIN tenant_settings ts ON ts.tenant_id = wr.tenant_id
      JOIN tenants t ON t.id = wr.tenant_id
      LEFT JOIN whatsapp_message_templates wmt
        ON wmt.tenant_id = wr.tenant_id
       AND wmt.message_type = 'reengagement'
       AND wmt.enabled = true
      WHERE ts.whatsapp_reengagement_enabled = true
    ),
    latest AS (
      SELECT DISTINCT ON (a.tenant_id, a.customer_id, a.service_id)
             a.id AS appointment_id, a.tenant_id, a.customer_id, a.service_id,
             a.start_at, a.service_name, c.name AS customer_name, c.phone,
             c.consent_messages, s.inactive_days, s.cooldown_days, s.message_template,
             t.name AS tenant_name, t.slug AS tenant_slug,
             t.timezone AS tenant_timezone, t.subscription_status, t.trial_ends_at, t.paid_until, t.promotional_access_until, t.past_due_since, t.current_period_end, t.asaas_subscription_id
        FROM appointments a
        JOIN settings s ON s.tenant_id = a.tenant_id
        JOIN customers c ON c.id = a.customer_id
        JOIN tenants t ON t.id = a.tenant_id
       WHERE a.status = 'completed'
         AND a.start_at < NOW() - (s.inactive_days::text || ' days')::interval
         AND c.consent_messages = true
         AND c.phone IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM appointments future
            WHERE future.tenant_id = a.tenant_id
              AND future.customer_id = a.customer_id
              AND future.status = 'confirmed'
              AND future.start_at > NOW()
         )
       ORDER BY a.tenant_id, a.customer_id, a.service_id, a.start_at DESC
    )
    SELECT l.*,
           FLOOR(EXTRACT(EPOCH FROM (NOW() - l.start_at)) / 86400)::int AS days_since
      FROM latest l
     WHERE NOT EXISTS (
       SELECT 1
         FROM whatsapp_reengagement_events e
        WHERE e.tenant_id = l.tenant_id
          AND e.customer_id = l.customer_id
          AND e.service_id = l.service_id
          AND e.last_appointment_id = l.appointment_id
         AND e.status IN ('QUEUED','SENT')
          AND NOT (e.status='QUEUED' AND e.updated_at < NOW()-INTERVAL '5 minutes')
     )
       AND NOT EXISTS (
       SELECT 1
         FROM whatsapp_reengagement_events e
        WHERE e.tenant_id = l.tenant_id
          AND e.customer_id = l.customer_id
          AND e.service_id = l.service_id
          AND e.sent_at > NOW() - (l.cooldown_days::text || ' days')::interval
     )
     LIMIT 200
  `);

  for (const row of rows) {
    const access = getAccessState(row, new Date(), row.tenant_timezone || "America/Sao_Paulo");
    if (!access.canSendWhatsApp) continue;

    // Mesma função usada na prévia do painel (lib/whatsapp-template.ts).
    const reengagementText = renderTemplate(String(row.message_template), {
      nome: row.customer_name,
      dias: String(row.days_since),
      servico: row.service_name || "atendimento",
      profissional: "",
      estabelecimento: row.tenant_name,
      data: "",
      hora: "",
      valor: "",
      link: `${(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "")}/${row.tenant_slug}`,
      avaliacao: "",
    });

    const event = await pool.query(
      `INSERT INTO whatsapp_reengagement_events
         (tenant_id,customer_id,service_id,last_appointment_id,status,recipient,content)
       VALUES ($1,$2,$3,$4,'QUEUED',$5,$6)
       ON CONFLICT (tenant_id,customer_id,service_id,last_appointment_id)
       DO UPDATE SET status='QUEUED',updated_at=NOW(),content=EXCLUDED.content,recipient=EXCLUDED.recipient
         WHERE (whatsapp_reengagement_events.status IN ('FAILED','SKIPPED')
                AND whatsapp_reengagement_events.updated_at <= NOW() - INTERVAL '6 hours')
            OR (whatsapp_reengagement_events.status='QUEUED'
                AND whatsapp_reengagement_events.updated_at <= NOW() - INTERVAL '5 minutes')
       RETURNING id`,
      [
        row.tenant_id,
        row.customer_id,
        row.service_id,
        row.appointment_id,
        row.phone,
        reengagementText,
      ]
    );
    if (!event.rows[0]) continue;

    await enqueueWhatsApp(
      "reengagement",
      {
        tenantId: row.tenant_id,
        customerId: row.customer_id,
        reengagementEventId: event.rows[0].id,
        kind: "reengagement",
        priority: 4,
        text: reengagementText,
      },
      { priority: 4, jobId: `reengagement-${event.rows[0].id}` }
    );
  }
}


export async function scanReminder24h() {
  if (!pool) return;
  const { rows } = await pool.query(`
    WITH due AS (
      SELECT a.id, a.tenant_id
      FROM appointments a
      JOIN tenants t ON t.id=a.tenant_id
      JOIN tenant_settings ts ON ts.tenant_id=a.tenant_id
      WHERE ts.whatsapp_reminders_enabled = true
        AND ts.reminder_window = 'DOUBLE_STEP'
        AND a.reminder_enabled = true AND a.reminder_channel = 'whatsapp'
        AND a.reminder_offset_minutes IS NULL
        AND a.status='confirmed'
        AND a.reminder_24h_sent=false
        AND (a.reminder_24h_lock_at IS NULL OR a.reminder_24h_lock_at < NOW()-INTERVAL '10 minutes')
        AND NOT EXISTS (SELECT 1 FROM whatsapp_job_outbox o WHERE o.dedupe_key='reminder-24h-'||a.id::text AND o.status IN ('sent','failed','blocked_quota','skipped'))
        AND a.start_at > NOW() + INTERVAL '23 hours'
        AND a.start_at <= NOW() + INTERVAL '24 hours'
      ORDER BY a.start_at
      LIMIT 200
      FOR UPDATE SKIP LOCKED
    )
    UPDATE appointments a
       SET reminder_24h_lock_at=NOW()
      FROM due
     WHERE a.id=due.id
    RETURNING a.id,a.tenant_id`);
  const accessCache = new Map<string, Awaited<ReturnType<typeof getTenantBillingAccess>>>();
  for (const row of rows) {
    let access = accessCache.get(row.tenant_id);
    if (access === undefined) {
      access = await getTenantBillingAccess(row.tenant_id);
      accessCache.set(row.tenant_id, access);
    }
    if (!access || !access.canSendWhatsApp) {
      await pool.query(`UPDATE appointments SET reminder_24h_lock_at=NULL WHERE id=$1`, [row.id]);
      continue;
    }
    try {
      await enqueueWhatsApp("reminder_24h", {
        tenantId: row.tenant_id, appointmentId: row.id, kind: "reminder_24h", priority: 2
      }, { priority: 2, jobId: `reminder-24h-${row.id}` });
    } catch (error) {
      await pool.query(`UPDATE appointments SET reminder_24h_lock_at=NULL WHERE id=$1 AND reminder_24h_sent=false`, [row.id]);
      throw error;
    }
  }
}

export async function scanPostServiceMessages() {
  if (!pool) return;
  const { rows } = await pool.query(`
    WITH due AS (
      SELECT a.id,a.tenant_id
      FROM appointments a
      JOIN tenant_settings ts ON ts.tenant_id=a.tenant_id
      WHERE ts.post_service_message_enabled = true
        AND NULLIF(BTRIM(ts.google_review_url), '') IS NOT NULL
        AND a.status='completed'
        AND a.post_service_due_at IS NOT NULL
        AND a.post_service_due_at <= NOW()
        AND a.post_service_due_at >= NOW() - INTERVAL '7 days'
        AND a.post_service_sent=false
        AND (a.post_service_lock_at IS NULL OR a.post_service_lock_at < NOW()-INTERVAL '10 minutes')
        AND NOT EXISTS (SELECT 1 FROM whatsapp_job_outbox o WHERE o.dedupe_key='post-service-'||a.id::text AND o.status IN ('sent','failed','blocked_quota','skipped'))
      ORDER BY a.post_service_due_at
      LIMIT 200
      FOR UPDATE SKIP LOCKED
    )
    UPDATE appointments a
       SET post_service_lock_at=NOW()
      FROM due
     WHERE a.id=due.id
    RETURNING a.id,a.tenant_id`);
  const accessCache = new Map<string, Awaited<ReturnType<typeof getTenantBillingAccess>>>();
  for (const row of rows) {
    let access = accessCache.get(row.tenant_id);
    if (access === undefined) {
      access = await getTenantBillingAccess(row.tenant_id);
      accessCache.set(row.tenant_id, access);
    }
    if (!access || !access.canSendWhatsApp) {
      await pool.query(`UPDATE appointments SET post_service_lock_at=NULL WHERE id=$1`, [row.id]);
      continue;
    }
    try {
      await enqueueWhatsApp("post_service", {
        tenantId: row.tenant_id, appointmentId: row.id, kind: "post_service", priority: 4
      }, { priority: 4, jobId: `post-service-${row.id}` });
    } catch (error) {
      await pool.query(`UPDATE appointments SET post_service_lock_at=NULL WHERE id=$1 AND post_service_sent=false`, [row.id]);
      throw error;
    }
  }
}

export async function scanReminders() {
  if (!pool) return;
  const { rows } = await pool.query(`
    WITH due AS (
      SELECT a.id,a.tenant_id
      FROM appointments a
      JOIN tenants t ON t.id=a.tenant_id
      JOIN tenant_settings ts ON ts.tenant_id=a.tenant_id
      WHERE ts.whatsapp_reminders_enabled = true
        AND a.status='confirmed'
        AND a.reminder_enabled = true AND a.reminder_channel = 'whatsapp'
        AND a.reminder_sent=false
        AND (a.reminder_lock_at IS NULL OR a.reminder_lock_at < NOW()-INTERVAL '10 minutes')
        AND NOT EXISTS (SELECT 1 FROM whatsapp_job_outbox o WHERE o.dedupe_key='reminder-'||a.id::text AND o.status IN ('sent','failed','blocked_quota','skipped'))
        AND a.start_at > NOW()
        AND a.reminder_due_at IS NOT NULL
        AND a.reminder_due_at <= NOW()
        AND a.start_at > NOW() + INTERVAL '5 minutes'
      ORDER BY a.start_at
      LIMIT 200
      FOR UPDATE SKIP LOCKED
    )
    UPDATE appointments a
       SET reminder_lock_at=NOW(),last_reminder_status='QUEUED'
      FROM due
     WHERE a.id=due.id
    RETURNING a.id,a.tenant_id`);
  const accessCache = new Map<string, Awaited<ReturnType<typeof getTenantBillingAccess>>>();
  for (const row of rows) {
    let access = accessCache.get(row.tenant_id);
    if (access === undefined) {
      access = await getTenantBillingAccess(row.tenant_id);
      accessCache.set(row.tenant_id, access);
    }
    if (!access || !access.canSendWhatsApp) {
      await pool.query(`UPDATE appointments SET reminder_lock_at=NULL,last_reminder_status='BLOCKED' WHERE id=$1`, [row.id]);
      continue;
    }
    try {
      await enqueueWhatsApp("reminder", {
        tenantId: row.tenant_id, appointmentId: row.id, kind:"reminder", priority: 2
      }, { priority: 2, jobId:`reminder-${row.id}` });
    } catch (error) {
      await pool.query(`UPDATE appointments SET reminder_lock_at=NULL,last_reminder_status='FAILED' WHERE id=$1 AND reminder_sent=false`, [row.id]);
      throw error;
    }
  }
}

export async function scanPushReminders() {
  if (!pool || !process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY || !process.env.VAPID_SUBJECT) return;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const { rows } = await pool.query(`WITH due AS (
    SELECT a.id,a.tenant_id FROM appointments a
    JOIN appointment_push_subscriptions s ON s.tenant_id=a.tenant_id AND s.appointment_id=a.id
    WHERE a.status='confirmed' AND a.reminder_enabled=true AND a.reminder_push_attempted_at IS NULL
      AND a.start_at>NOW()+INTERVAL '5 minutes'
      AND a.start_at-(COALESCE(a.reminder_offset_minutes,60)*INTERVAL '1 minute')<=NOW()
    ORDER BY a.start_at LIMIT 100 FOR UPDATE OF a SKIP LOCKED
  ) UPDATE appointments a SET reminder_push_attempted_at=NOW() FROM due
    WHERE a.tenant_id=due.tenant_id AND a.id=due.id RETURNING a.id,a.tenant_id`);
  for (const row of rows) {
    const access = await getTenantBillingAccess(row.tenant_id);
    if (!access?.canSendWhatsApp) {
      await pool.query(`UPDATE appointments SET reminder_push_attempted_at=NULL WHERE tenant_id=$1 AND id=$2 AND reminder_push_sent_at IS NULL`, [row.tenant_id, row.id]);
      continue;
    }
    try {
      const result = await pool.query(`SELECT a.service_name,a.start_at,a.cancel_token,t.slug,t.timezone,
        s.subscription_ciphertext FROM appointments a
        JOIN tenants t ON t.id=a.tenant_id
        JOIN appointment_push_subscriptions s ON s.tenant_id=a.tenant_id AND s.appointment_id=a.id
          WHERE a.tenant_id=$1 AND a.id=$2 AND a.status='confirmed' AND a.reminder_enabled=true
            AND a.start_at>NOW()+INTERVAL '5 minutes'
            AND a.start_at-(COALESCE(a.reminder_offset_minutes,60)*INTERVAL '1 minute')<=NOW()`, [row.tenant_id, row.id]);
      const item = result.rows[0];
      if (!item) continue;
      const subscription = JSON.parse(decryptSecret(item.subscription_ciphertext));
      const date = new Intl.DateTimeFormat("pt-BR", { timeZone: item.timezone || "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(item.start_at));
      await webpush.sendNotification(subscription, JSON.stringify({ id: row.id,
        body: `${item.service_name} em ${date}. Toque para ver os detalhes.`,
        url: `/${encodeURIComponent(item.slug)}/meu-agendamento/${encodeURIComponent(item.cancel_token)}` }), { TTL: 3600 });
      await pool.query(`UPDATE appointments SET reminder_push_sent_at=NOW() WHERE tenant_id=$1 AND id=$2`, [row.tenant_id, row.id]);
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await pool.query(`DELETE FROM appointment_push_subscriptions WHERE tenant_id=$1 AND appointment_id=$2`, [row.tenant_id, row.id]);
      console.error("[push-reminder] delivery failed", { appointmentId: row.id, status: status || "error" });
    }
  }
}

export async function scanConfirmations() {
  if (!pool) return;
  const { rows } = await pool.query(`
    WITH due AS (
      SELECT a.id,a.tenant_id
        FROM appointments a
        JOIN tenants t ON t.id=a.tenant_id
        JOIN customers c ON c.id=a.customer_id
       WHERE a.status='confirmed'
         AND a.whatsapp_confirmation_sent=false
         AND (a.whatsapp_confirmation_lock_at IS NULL OR a.whatsapp_confirmation_lock_at<NOW()-INTERVAL '10 minutes')
         AND a.created_at>NOW()-INTERVAL '7 days'
         AND a.start_at>NOW()
         AND t.whatsapp_instance_name IS NOT NULL
         AND COALESCE(c.consent_messages,true)=true
         AND NOT EXISTS (
           SELECT 1 FROM whatsapp_job_outbox o
            WHERE o.dedupe_key='confirmation-'||a.id::text
              AND o.status IN ('sent','failed','blocked_quota','skipped')
         )
       ORDER BY a.created_at
       LIMIT 200
       FOR UPDATE OF a SKIP LOCKED
    )
    UPDATE appointments a SET whatsapp_confirmation_lock_at=COALESCE(a.whatsapp_confirmation_lock_at,NOW())
      FROM due WHERE a.id=due.id
      RETURNING a.id,a.tenant_id`);

  for (const row of rows) {
    try {
      await enqueueWhatsApp("confirmation", {
        tenantId: row.tenant_id, appointmentId: row.id, kind: "confirmation", priority: 1,
      }, { priority: 1, jobId: `confirmation-${row.id}` });
    } catch (error) {
      await pool.query(`UPDATE appointments SET whatsapp_confirmation_lock_at=NULL WHERE id=$1 AND whatsapp_confirmation_sent=false`, [row.id]);
      throw error;
    }
  }
}

