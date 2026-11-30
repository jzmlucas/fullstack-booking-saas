import { Worker } from "bullmq";
import { chatbotInboundQueue, redisConnection, withWhatsAppInstanceSlot } from "./queue";
import { processWhatsAppJob } from "./messages";
import { getTenantWhatsappCredentials } from "../lib/whatsapp";
import { pool } from "../lib/db";
import { reconcileBillingSubscriptions, runBillingMaintenance } from "../lib/billing";
import { reconcileMercadoPagoClubPayments } from "../lib/club-mercadopago-reconciliation";
import { processPaidAnalysisQueue } from "../lib/ai-analysis-paid-worker";
import { reconcilePendingAnalysisPix } from "../lib/ai-analysis-mp";
import { autoCompleteOverdueAppointments } from "../lib/appointment-auto-completion";
import { enqueueWhatsApp } from "../lib/whatsapp-jobs";
import { askChatbot } from "../lib/chatbot-ai";
import {
  canSendWhatsApp,
  cleanupWhatsAppInboundEvents,
  clearJobReservation,
  dispatchPendingWhatsAppJobs,
  finishOutboxJob,
  maintainChatbotMemory,
  reconcileQueuedWhatsAppJobs,
  recoverBillingBlockedWhatsAppJobs,
  repairQuotaReservations,
  repairSentAppointmentFlags,
  reconcileStatuses,
  scheduleTask,
  scanBillingLifecycleEmails,
  scanConfirmations,
  scanPostServiceMessages,
  scanPushReminders,
  scanReminder24h,
  scanReminders,
  scanReengagement,
  syncChatbotKnowledgeBatch,
} from "./maintenance";

const WORKER_ID = `whatsapp-${process.pid}`;
const configuredConcurrency = Number.parseInt(process.env.WHATSAPP_WORKER_CONCURRENCY || "2", 10);
const WORKER_CONCURRENCY = Number.isFinite(configuredConcurrency)
  ? Math.min(20, Math.max(1, configuredConcurrency))
  : 2;

const worker = new Worker("whatsapp", async job => {
  if (!(await canSendWhatsApp(job.data.tenantId))) {
    console.warn(`[billing-gate] WhatsApp job ${job.id} blocked for tenant ${job.data.tenantId}`);
    await clearJobReservation(job.data, "blocked_billing").catch(console.error);
    await finishOutboxJob(job, "blocked_billing").catch(error => console.error("[whatsapp-outbox] could not save billing block", error));
    return { outcome: "blocked_billing" };
  }
  const creds=await getTenantWhatsappCredentials(job.data.tenantId);
  const instance=creds?.instanceName || job.data.tenantId;
  const randomDelay=3000+Math.floor(Math.random()*5001);
  try {
    return await withWhatsAppInstanceSlot(instance, randomDelay, async () => {
      const outcome = await processWhatsAppJob(job.data);
      if (outcome === "skipped") await clearJobReservation(job.data, "skipped").catch(console.error);
      await finishOutboxJob(job, outcome || "skipped").catch(error => console.error("[whatsapp-outbox] could not save outcome", error));
      return { outcome: outcome || "skipped" };
    });
  } catch (error:any) {
    if (String(error?.message||"") === "WHATSAPP_DISCONNECTED" && pool && job.data.appointmentId) {
      const {rows}=await pool.query(`SELECT start_at FROM appointments WHERE id=$1 AND tenant_id=$2`,[job.data.appointmentId,job.data.tenantId]);
      if (rows[0] && new Date(rows[0].start_at).getTime() > Date.now()) {
        await enqueueWhatsApp(job.data.kind, job.data, {
          delay: 60_000,
          priority: job.data.priority || 2,
          jobId: `retry-${job.data.kind}-${job.data.appointmentId}-${Math.floor(Date.now()/60000)}`,
        });
        await finishOutboxJob(job, "retrying");
        return { outcome: "retrying" };
      }
    }
    throw error;
  }
}, { connection: redisConnection, concurrency: WORKER_CONCURRENCY });

const chatbotInboundWorker = new Worker("chatbot-inbound", async job => {
  if (!pool) throw new Error("DATABASE_UNAVAILABLE");
  const { tenantId, contact, messageId } = job.data as { tenantId: string; contact: string; messageId: string };
  const event = await pool.query(`SELECT m.content,c.enabled,COALESCE(t.is_demo,false) AS is_demo,COALESCE(v.status,'bot') AS conversation_status
    FROM whatsapp_messages m JOIN chatbot_settings c ON c.tenant_id=m.tenant_id
    JOIN tenants t ON t.id=m.tenant_id
    LEFT JOIN chatbot_conversations v ON v.tenant_id=m.tenant_id AND v.contact=m.recipient
    WHERE m.tenant_id=$1 AND m.provider_message_id=$2 AND m.recipient=$3 AND m.direction='IN' LIMIT 1`,
    [tenantId, messageId, contact]);
  const row = event.rows[0];
  if (!row?.enabled || row.is_demo || row.conversation_status !== "bot" || !row.content) return { outcome: "skipped" };
  const answer = await withWhatsAppInstanceSlot(`chatbot:${tenantId}:${contact}`, 0,
    () => askChatbot({ tenantId, contact, eventId: messageId, message: row.content }));
  if (answer.reply) await enqueueWhatsApp("chatbot", { tenantId, kind: "chatbot", recipient: contact,
    text: answer.reply, priority: 4 }, { priority: 4, jobId: `chatbot-${tenantId}-${messageId}` });
  await pool.query(`UPDATE whatsapp_inbound_events SET outcome=$3,updated_at=NOW()
    WHERE tenant_id=$1 AND provider_message_id=$2`, [tenantId, messageId, answer.handoff ? "chatbot_handoff" : "chatbot_answered"]);
  return { outcome: "processed" };
}, { connection: redisConnection, concurrency: 2 });

chatbotInboundWorker.on("failed", (job, error) => {
  console.error("[chatbot-inbound] failed", { jobId: job?.id, error: error.message });
  if (pool && job && job.attemptsMade >= Number(job.opts.attempts || 1)) {
    void pool.query(`UPDATE whatsapp_inbound_events SET outcome='chatbot_failed',updated_at=NOW()
      WHERE tenant_id=$1 AND provider_message_id=$2`, [job.data.tenantId, job.data.messageId]);
  }
});

if (pool) scheduleTask("chatbot-inbound-recovery", async () => {
  const { rows } = await pool!.query(`SELECT e.tenant_id,e.provider_message_id,m.recipient
    FROM whatsapp_inbound_events e JOIN whatsapp_messages m
      ON m.tenant_id=e.tenant_id AND m.provider_message_id=e.provider_message_id AND m.direction='IN'
    WHERE e.outcome='chatbot_queued' AND e.updated_at<NOW()-INTERVAL '2 minutes'
    ORDER BY e.updated_at LIMIT 50`);
  for (const row of rows) {
    const jobId = `inbound-${(await import("node:crypto")).createHash("sha256")
      .update(`${row.tenant_id}:${row.provider_message_id}:chatbot-inbound`).digest("hex")}`;
    const existing = await chatbotInboundQueue.getJob(jobId);
    if (existing && (await existing.getState()) === "failed") {
      await pool!.query(`UPDATE whatsapp_inbound_events SET outcome='chatbot_failed',updated_at=NOW()
        WHERE tenant_id=$1 AND provider_message_id=$2`, [row.tenant_id, row.provider_message_id]);
    } else if (!existing) await chatbotInboundQueue.add("reply", { tenantId: row.tenant_id,
      contact: row.recipient, messageId: row.provider_message_id }, { jobId });
  }
}, 60_000, 7_000);

worker.on("completed", job => console.log(`[${WORKER_ID}] completed ${job.id}`));
worker.on("failed", (job, err) => {
  console.error(`[${WORKER_ID}] failed ${job?.id}`,err);
  if (pool && job?.data?.outboxId && job.attemptsMade >= Number(job.opts.attempts || 1)) {
    void clearJobReservation(job.data, "failed").catch(dbError => console.error("[whatsapp] could not release failed reservation", dbError));
    void pool.query(
      `UPDATE whatsapp_job_outbox SET status='failed',completed_at=NOW(),updated_at=NOW(),dispatch_locked_at=NULL,last_error=$2 WHERE id=$1 AND status='queued'`,
      [job.data.outboxId, String(err?.message || err).slice(0, 1000)]
    ).catch(dbError => console.error("[whatsapp-outbox] could not record final failure", dbError));
  }
});

scheduleTask("reminder-24h-scan", scanReminder24h, 60_000, 0);
scheduleTask("confirmation-scan", scanConfirmations, 60_000, 2_500);
scheduleTask("reminder-scan", scanReminders, 60_000, 5_000);
scheduleTask("push-reminder-scan", scanPushReminders, 60_000, 8_000);
scheduleTask("post-service-scan", scanPostServiceMessages, 60_000, 10_000);
if (pool) scheduleTask("appointment-auto-completion", async () => {
  const result = await autoCompleteOverdueAppointments(pool!);
  if (result.completed) console.log(`[appointment-auto-completion] completed ${result.completed} appointment(s)`);
  for (const failure of result.creditSyncFailures) console.error("[appointment-auto-completion] club credit sync failed", failure);
}, 60_000, 15_000);
scheduleTask("billing-maintenance", runBillingMaintenance, 60_000, 20_000);
scheduleTask("reconcile", reconcileStatuses, 60_000, 25_000);
scheduleTask("billing-reconcile", reconcileBillingSubscriptions, 15 * 60_000, 30_000);
if (pool) scheduleTask("club-mp-reconcile", () => reconcileMercadoPagoClubPayments(pool!), 15 * 60_000, 35_000);
if (pool) scheduleTask("analysis-paid-generation", () => processPaidAnalysisQueue(pool!), 10_000, 5_000);
if (pool) scheduleTask("analysis-pix-reconcile", () => reconcilePendingAnalysisPix(pool!), 60_000, 15_000);
scheduleTask("billing-email-scan", scanBillingLifecycleEmails, 15 * 60_000, 40_000);
scheduleTask("reengagement-scan", scanReengagement, 60_000, 45_000);
scheduleTask("whatsapp-inbox-retention", cleanupWhatsAppInboundEvents, 24 * 60 * 60_000, 50_000);
scheduleTask("chatbot-memory", maintainChatbotMemory, 15 * 60_000, 55_000);
scheduleTask("chatbot-knowledge", syncChatbotKnowledgeBatch, 60_000, 15_000);
scheduleTask("whatsapp-outbox-dispatch", dispatchPendingWhatsAppJobs, 5_000, 1_000);
scheduleTask("whatsapp-outbox-reconcile", reconcileQueuedWhatsAppJobs, 30_000, 2_000);
scheduleTask("whatsapp-outbox-billing-recovery", recoverBillingBlockedWhatsAppJobs, 5 * 60_000, 3_000);
scheduleTask("whatsapp-outbox-appointment-repair", repairSentAppointmentFlags, 60_000, 4_000);
scheduleTask("whatsapp-quota-reservation-repair", repairQuotaReservations, 60_000, 5_000);
console.log(`${WORKER_ID} started`);
