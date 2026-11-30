import { redisConnection, withWhatsAppInstanceSlot } from "./queue";
import { commitQuota, processWhatsAppJob, releaseQuota } from "./messages";
import { getTenantWhatsappCredentials, statusInstancia, configurarWebhook } from "../lib/whatsapp";
import { pool } from "../lib/db";
import { reconcileBillingSubscriptions, runBillingMaintenance } from "../lib/billing";
import { getAccessState } from "../lib/billing-access";
import { renderTemplate } from "../lib/whatsapp-template";
import { sendBillingLifecycleEmail, type BillingLifecycleEmailType } from "../lib/email";
import { reconcileMercadoPagoClubPayments } from "../lib/club-mercadopago-reconciliation";
import { processPaidAnalysisQueue } from "../lib/ai-analysis-paid-worker";
import { reconcilePendingAnalysisPix } from "../lib/ai-analysis-mp";
import { autoCompleteOverdueAppointments } from "../lib/appointment-auto-completion";
import { enqueueWhatsApp, publishWhatsAppOutbox } from "../lib/whatsapp-jobs";
import { decryptSecret } from "../lib/secret-box";
import { syncChatbotKnowledge } from "../lib/chatbot-ai";
import webpush from "web-push";

/** Run one maintenance task at a time and spread startup database traffic. */
export function scheduleTask(name: string, task: () => Promise<unknown> | void, intervalMs: number, initialDelayMs: number) {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await task();
    } catch (error) {
      console.error(`[${name}]`, error);
    } finally {
      running = false;
    }
  };

  setTimeout(() => {
    void run();
    setInterval(() => void run(), intervalMs);
  }, initialDelayMs);
}


export {
  canSendWhatsApp,
  getTenantBillingAccess,
  reconcileStatuses,
  scanConfirmations,
  scanPostServiceMessages,
  scanPushReminders,
  scanReminder24h,
  scanReminders,
  scanReengagement,
} from "./tasks/appointment-messaging";
export {
  calendarDayAge,
  cleanupWhatsAppInboundEvents,
  localDateKey,
  maintainChatbotMemory,
  repairQuotaReservations,
  repairSentAppointmentFlags,
  scanBillingLifecycleEmails,
  syncChatbotKnowledgeBatch,
} from "./tasks/account-maintenance";
export {
  clearJobReservation,
  dispatchPendingWhatsAppJobs,
  finishOutboxJob,
  reconcileQueuedWhatsAppJobs,
  recoverBillingBlockedWhatsAppJobs,
} from "./tasks/whatsapp-outbox";
