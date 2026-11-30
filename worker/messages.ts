import { pool } from "../lib/db";
import { enviarMensagem, getTenantWhatsappCredentials, statusInstancia } from "../lib/whatsapp";
import { formatBRL } from "../lib/utils";
import { sendWhatsAppQuotaAlertEmail } from "../lib/email";
import { renderTemplate } from "../lib/whatsapp-template";

const TRIAL_WHATSAPP_LIMIT = 100;
const instanceStateCache = new Map<string, { open: boolean; checkedAt: number }>();
const messageTemplateCache = new Map<string, { template: string; expiresAt: number }>();

type Job = {
  tenantId: string;
  appointmentId?: string;
  customerId?: string;
  reengagementEventId?: string;
  kind: "confirmation" | "reminder_24h" | "reminder" | "reschedule" | "cancellation" | "response" | "chatbot" | "post_service" | "reengagement";
  priority: number;
  text?: string;
  recipient?: string;
  manual?: boolean;
  customerName?: string;
  outboxId?: string;
  responseType?: "confirm" | "reschedule" | "cancellation" | "invalid";
};

function fmtDate(date: Date, timezone: string) {
  return date.toLocaleString("pt-BR", {
    timeZone: timezone || "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

async function logMessage(p: {
  tenantId: string; appointmentId?: string; template?: string; recipient?: string;
  content?: string; status: string; error?: string; providerMessageId?: string;
}) {
  if (!pool) return;
  await pool.query(
    `INSERT INTO whatsapp_messages
      (tenant_id,appointment_id,direction,message_type,template,recipient,content,provider_message_id,status,error_message,sent_at)
     VALUES ($1,$2,'OUT','TEXT',$3,$4,$5,$6::varchar,
       COALESCE((SELECT status FROM whatsapp_provider_message_updates WHERE tenant_id=$1 AND provider_message_id=$6::varchar),$7::varchar),
       $8,CASE WHEN COALESCE((SELECT status FROM whatsapp_provider_message_updates WHERE tenant_id=$1 AND provider_message_id=$6::varchar),$7::varchar) IN ('SENT','DELIVERED','READ','PLAYED') THEN NOW() ELSE NULL END)`,
    [p.tenantId,p.appointmentId||null,p.template||null,p.recipient||null,p.content||null,p.providerMessageId||null,p.status,p.error||null]
  );
}

async function ensureCycle(client: any, tenantId: string) {
  const { rows } = await client.query(
    `SELECT t.id,t.plan,t.subscription_status,COALESCE(t.subscription_started_at,t.created_at) subscription_started_at,
            COALESCE(t.cycle_started_at,t.subscription_started_at,t.created_at) cycle_started_at,
            t.cycle_ends_at,p.monthly_message_limit
       FROM tenants t JOIN whatsapp_plans p ON p.code=t.plan
      WHERE t.id=$1 FOR UPDATE`,
    [tenantId]
  );
  const t = rows[0];
  if (!t) return null;
  let start = new Date(t.cycle_started_at);
  let end = new Date(t.cycle_ends_at);
  const now = new Date();
  while (end <= now) {
    start = end;
    const next = new Date(start);
    next.setMonth(next.getMonth()+1);
    end = next;
  }
  if (start.getTime() !== new Date(t.cycle_started_at).getTime() || end.getTime() !== new Date(t.cycle_ends_at).getTime()) {
    await client.query(
      `UPDATE tenants SET cycle_started_at=$2,cycle_ends_at=$3 WHERE id=$1`,
      [tenantId,start,end]
    );
  }
  const { rows: cycleRows } = await client.query(
    `INSERT INTO whatsapp_message_cycles
       (tenant_id,plan_code,cycle_started_at,cycle_ends_at,used_messages,limit_messages)
     VALUES ($1,$2,$3,$4,0,$5)
     ON CONFLICT (tenant_id,cycle_started_at)
     DO UPDATE SET plan_code=EXCLUDED.plan_code,limit_messages=EXCLUDED.limit_messages,updated_at=NOW()
     RETURNING *`,
    [tenantId,t.plan,start,end,t.subscription_status === "trialing" ? Math.min(Number(t.monthly_message_limit), TRIAL_WHATSAPP_LIMIT) : Number(t.monthly_message_limit)]
  );
  return cycleRows[0];
}

type QuotaResult = { allowed: true; cycleId: string; used: number; limit: number; cycleEndsAt: Date };
export async function reserveQuota(tenantId: string, priority: number, reservationKey: string): Promise<QuotaResult | {allowed:false;reason:string}> {
  if (!pool) return { allowed: true, cycleId:"local", used:0, limit:Number.MAX_SAFE_INTEGER, cycleEndsAt:new Date() };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const cycle = await ensureCycle(client, tenantId);
    if (!cycle) { await client.query("ROLLBACK"); return { allowed:false, reason:"TENANT_NOT_FOUND" }; }
    const existing = await client.query(
      `SELECT cycle_id,status FROM whatsapp_quota_reservations WHERE reservation_key=$1 FOR UPDATE`,
      [reservationKey]
    );
    const reservation = existing.rows[0];
    if (reservation?.status === "committed") {
      await client.query("COMMIT");
      return { allowed:false, reason:"ALREADY_COMMITTED" };
    }
    if (reservation?.status === "reserved" && reservation.cycle_id === cycle.id) {
      await client.query("COMMIT");
      return { allowed:true,cycleId:cycle.id,used:Number(cycle.used_messages),limit:Number(cycle.limit_messages),cycleEndsAt:cycle.cycle_ends_at };
    }
    if (reservation?.status === "reserved") {
      await client.query(
        `UPDATE whatsapp_message_cycles SET reserved_messages=GREATEST(0,reserved_messages-1),updated_at=NOW() WHERE id=$1`,
        [reservation.cycle_id]
      );
    }
    const { rows } = await client.query(
      `UPDATE whatsapp_message_cycles
          SET reserved_messages=reserved_messages+1,updated_at=NOW()
        WHERE id=$1 AND used_messages + reserved_messages < limit_messages
      RETURNING used_messages,reserved_messages,limit_messages`,
      [cycle.id]
    );
    if (!rows[0]) {
      if (reservation?.status === "reserved") {
        await client.query(`UPDATE whatsapp_quota_reservations SET status='released',updated_at=NOW() WHERE reservation_key=$1`, [reservationKey]);
        await client.query("COMMIT");
      } else {
        await client.query("ROLLBACK");
      }
      return { allowed:false, reason:"LIMIT" };
    }
    if (reservation) {
      await client.query(
        `UPDATE whatsapp_quota_reservations SET cycle_id=$2,status='reserved',updated_at=NOW() WHERE reservation_key=$1`,
        [reservationKey,cycle.id]
      );
    } else {
      await client.query(
        `INSERT INTO whatsapp_quota_reservations(reservation_key,tenant_id,cycle_id,status) VALUES($1,$2,$3,'reserved')`,
        [reservationKey,tenantId,cycle.id]
      );
    }
    await client.query("COMMIT");
    return {allowed:true,cycleId:cycle.id,used:rows[0].used_messages,limit:rows[0].limit_messages,cycleEndsAt:cycle.cycle_ends_at};
  } catch(e) { await client.query("ROLLBACK").catch(()=>{}); throw e; }
  finally { client.release(); }
}

export async function commitQuota(cycleId: string, reservationKey: string) {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const reservation = await client.query(
      `UPDATE whatsapp_quota_reservations SET status='committed',updated_at=NOW()
        WHERE reservation_key=$1 AND status='reserved' RETURNING cycle_id`,
      [reservationKey]
    );
    if (!reservation.rows[0]) {
      await client.query("COMMIT");
      return undefined;
    }
    const { rows } = await client.query(
      `UPDATE whatsapp_message_cycles
          SET reserved_messages=GREATEST(0,reserved_messages-1),used_messages=used_messages+1,updated_at=NOW()
        WHERE id=$1
        RETURNING used_messages,limit_messages,warning_80_sent_at,warning_100_sent_at,cycle_ends_at`,
      [reservation.rows[0].cycle_id || cycleId]
    );
    await client.query("COMMIT");
    return rows[0];
  } catch(error) { await client.query("ROLLBACK").catch(()=>{}); throw error; }
  finally { client.release(); }
}

export async function releaseQuota(cycleId: string, reservationKey: string) {
  if (!pool) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const reservation = await client.query(
      `UPDATE whatsapp_quota_reservations SET status='released',updated_at=NOW()
        WHERE reservation_key=$1 AND status='reserved' RETURNING cycle_id`,
      [reservationKey]
    );
    if (reservation.rows[0]) {
      await client.query(
        `UPDATE whatsapp_message_cycles SET reserved_messages=GREATEST(0,reserved_messages-1),updated_at=NOW() WHERE id=$1`,
        [reservation.rows[0].cycle_id || cycleId]
      );
    }
    await client.query("COMMIT");
  } catch(error) { await client.query("ROLLBACK").catch(()=>{}); throw error; }
  finally { client.release(); }
}

/**
 * Link público de gerenciamento do agendamento.
 * Falha de forma explícita se faltar slug/token: é melhor não enviar a
 * mensagem do que mandar ao cliente um link quebrado ("/undefined/...").
 */
function manageUrl(slug: unknown, token: unknown): string {
  const s = typeof slug === "string" ? slug.trim() : "";
  const t = typeof token === "string" ? token.trim() : "";

  if (!s || !t) {
    throw new Error("MANAGE_URL_MISSING_DATA");
  }

  const base = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");

  return `${base}/${encodeURIComponent(s)}/meu-agendamento/${encodeURIComponent(t)}`;
}


async function getMessageTemplate(tenantId: string, key: import("../lib/whatsapp-template").WhatsAppTemplateKey) {
  const { DEFAULT_TEMPLATES } = await import("../lib/whatsapp-template");
  if (!pool) return DEFAULT_TEMPLATES[key];
  const cacheKey = `${tenantId}:${key}`;
  const cached = messageTemplateCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.template;
  const { rows } = await pool.query(
    `SELECT template FROM whatsapp_message_templates
      WHERE tenant_id=$1 AND message_type=$2 AND enabled=true
      LIMIT 1`,
    [tenantId, key]
  );
  const template = rows[0]?.template || DEFAULT_TEMPLATES[key];
  messageTemplateCache.set(cacheKey, { template, expiresAt: Date.now() + 30_000 });
  return template;
}

async function instanceIsOpen(instanceName: string, instanceToken: string) {
  const cached = instanceStateCache.get(instanceName);
  if (cached && Date.now() - cached.checkedAt < 15_000) return cached.open;
  const state = await statusInstancia(instanceName, instanceToken);
  const raw = state?.instance?.state || state?.state;
  const open = raw === "open";
  instanceStateCache.set(instanceName, { open, checkedAt: Date.now() });
  if (instanceStateCache.size > 2_000) {
    for (const [key, value] of instanceStateCache) if (Date.now() - value.checkedAt > 60_000) instanceStateCache.delete(key);
  }
  return open;
}

function templateValues(appt: any, tenant: any, link: string) {
  const start = new Date(appt.start_at);
  return {
    nome: appt.customer_name || "",
    servico: appt.service_name || "atendimento",
    profissional: appt.professional_name || "Profissional",
    estabelecimento: tenant.name || "",
    data: start.toLocaleDateString("pt-BR", { timeZone: tenant.timezone || "America/Sao_Paulo" }),
    hora: start.toLocaleTimeString("pt-BR", { timeZone: tenant.timezone || "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }),
    valor: formatBRL(Number(appt.price_cents || 0)),
    link,
    dias: "0",
    avaliacao: "",
  };
}

export async function processWhatsAppJob(job: Job) {
  if (!pool) return "skipped" as const;
  let appt:any=null;
  let tenant:any=null;
  let reengagement:any=null;

  if (job.kind === "chatbot") {
    const { rows } = await pool.query(
      `SELECT t.id,t.name,t.slug,t.timezone,t.whatsapp_status,t.plan,c.enabled
         FROM tenants t JOIN chatbot_settings c ON c.tenant_id=t.id
        WHERE t.id=$1`, [job.tenantId]
    );
    tenant = rows[0];
    if (!tenant || (!job.manual && !tenant.enabled) || !job.recipient || !job.text) return "skipped" as const;
    const conversation = await pool.query(
      `SELECT status FROM chatbot_conversations WHERE tenant_id=$1 AND contact=$2`,
      [job.tenantId, job.recipient],
    );
    if (job.manual ? conversation.rows[0]?.status !== "human" : conversation.rows[0]?.status === "human") return "skipped" as const;
  }

  if (job.kind === "chatbot") {
    // User initiated replies are handled by the chatbot configuration and use
    // the normal WhatsApp quota/outbox path below.
  } else if (job.kind === "reengagement") {
    const { rows } = await pool.query(
      `SELECT e.id event_id,e.customer_id,e.service_id,e.last_appointment_id,
              a.start_at AS last_appointment_at,
              c.name customer_name,c.phone customer_phone,c.consent_messages,
              s.name service_name,t.name tenant_name,t.slug,t.timezone,t.plan,
              ts.whatsapp_reengagement_enabled
         FROM whatsapp_reengagement_events e
         JOIN customers c ON c.id=e.customer_id
         LEFT JOIN appointments a ON a.id=e.last_appointment_id
         LEFT JOIN services s ON s.id=e.service_id
         JOIN tenants t ON t.id=e.tenant_id
         LEFT JOIN tenant_settings ts ON ts.tenant_id=t.id
        WHERE e.id=$1 AND e.tenant_id=$2
        LIMIT 1`,
      [job.reengagementEventId, job.tenantId]
    );
    reengagement = rows[0];
    tenant = reengagement;
    if (!tenant || !reengagement) return "skipped" as const;
    if (!reengagement.whatsapp_reengagement_enabled) {
      await pool.query(`UPDATE whatsapp_reengagement_events SET status='SKIPPED',updated_at=NOW() WHERE id=$1`, [reengagement.event_id]);
      return "skipped" as const;
    }
    if (reengagement.consent_messages === false) {
      await pool.query(`UPDATE whatsapp_reengagement_events SET status='SKIPPED',updated_at=NOW() WHERE id=$1`, [reengagement.event_id]);
      return "skipped" as const;
    }
  } else {
    if (job.appointmentId) {
      const {rows}=await pool.query(
        `SELECT a.*,p.name professional_name,c.name customer_name,c.phone customer_phone,
                c.consent_messages,t.name tenant_name,t.slug,t.timezone,t.whatsapp_status,t.plan,
                ts.whatsapp_reminders_enabled,ts.post_service_message_enabled,ts.google_review_url
           FROM appointments a
           JOIN professionals p ON p.id=a.professional_id
           JOIN customers c ON c.id=a.customer_id
           JOIN tenants t ON t.id=a.tenant_id
           LEFT JOIN tenant_settings ts ON ts.tenant_id=t.id
          WHERE a.id=$1 AND a.tenant_id=$2 LIMIT 1`,
        [job.appointmentId,job.tenantId]
      );
      appt=rows[0];
    }
    tenant = appt ? {
      id: appt.tenant_id, name: appt.tenant_name, slug: appt.slug,
      timezone: appt.timezone, whatsapp_status: appt.whatsapp_status, plan: appt.plan,
    } : null;
    if (!tenant || !appt) return "skipped" as const;
    if (job.kind === "response") {
      const expectedStatus = { confirm: "CONFIRMED", reschedule: "RESCHEDULE", cancellation: "CANCELLED", invalid: "PENDING" }[job.responseType || "invalid"];
      const expectedAppointmentStatus = job.responseType === "cancellation" ? "cancelled" : "confirmed";
      if (appt.status !== expectedAppointmentStatus || appt.reminder_response_status !== expectedStatus ||
        new Date(appt.start_at).getTime() <= Date.now()) return "skipped" as const;
    }
    if (job.kind !== "response" && appt.customer_phone && appt.consent_messages===false) return "skipped" as const;
    const reminderJob = job.kind === "reminder" || job.kind === "reminder_24h";
    if (reminderJob && (appt.status !== "confirmed" || !appt.reminder_enabled || appt.reminder_channel !== "whatsapp" ||
      (job.kind === "reminder" && (appt.reminder_sent || !appt.reminder_due_at || new Date(appt.reminder_due_at).getTime() > Date.now())) ||
      (job.kind === "reminder_24h" && appt.reminder_offset_minutes != null))) {
      if (job.kind === "reminder") await pool.query(`UPDATE appointments SET reminder_lock_at=NULL WHERE id=$1 AND tenant_id=$2`, [appt.id, job.tenantId]);
      else await pool.query(`UPDATE appointments SET reminder_24h_lock_at=NULL WHERE id=$1 AND tenant_id=$2`, [appt.id, job.tenantId]);
      return "skipped" as const;
    }
    if (reminderJob && !appt.whatsapp_reminders_enabled) {
      if (job.kind === "reminder") await pool.query(`UPDATE appointments SET reminder_lock_at=NULL,last_reminder_status='BLOCKED' WHERE id=$1`, [appt.id]);
      else await pool.query(`UPDATE appointments SET reminder_24h_lock_at=NULL WHERE id=$1`, [appt.id]);
      return "skipped" as const;
    }
    if (job.kind === "post_service" && (!appt.post_service_message_enabled || !appt.google_review_url || appt.status !== "completed" || !appt.post_service_due_at || new Date(appt.post_service_due_at).getTime() > Date.now())) {
      await pool.query(`UPDATE appointments SET post_service_lock_at=NULL WHERE id=$1`, [appt.id]);
      return "skipped" as const;
    }
  }
  const recipient = job.kind === "chatbot" ? job.recipient : job.kind === "reengagement" ? reengagement.customer_phone : appt.customer_phone;
  const creds=await getTenantWhatsappCredentials(job.tenantId);
  if (!creds || creds.status !== "CONECTADO") {
    await logMessage({tenantId:job.tenantId,appointmentId:job.appointmentId,status:"AGUARDANDO_CONEXAO",recipient});
    throw new Error("WHATSAPP_DISCONNECTED");
  }
  try {
    const isOpen=await instanceIsOpen(creds.instanceName,creds.instanceToken);
    if (!isOpen) {
      await pool.query(`UPDATE tenants SET whatsapp_status='DESCONECTADO',whatsapp_status_updated_at=NOW() WHERE id=$1`,[job.tenantId]);
      throw new Error("WHATSAPP_DISCONNECTED");
    }
  } catch(e) {
    await logMessage({tenantId:job.tenantId,appointmentId:job.appointmentId,status:"AGUARDANDO_CONEXAO",recipient,error:String(e)});
    throw e;
  }

  let text="";
  const appointmentLink = appt
    ? manageUrl(tenant.slug ?? appt.slug, appt.cancel_token)
    : "";

  switch(job.kind) {
    case "chatbot": {
      text = job.text || "";
      break;
    }
    case "reengagement": {
      const days = Math.max(1, Math.floor(
        (Date.now() - new Date(reengagement.last_appointment_at).getTime()) / 86_400_000
      ));
      if (job.text) {
        text = job.text;
      } else {
        const template = await getMessageTemplate(job.tenantId, "reengagement");
        text = renderTemplate(template, {
          nome: reengagement.customer_name,
          dias: String(days),
          servico: reengagement.service_name || "atendimento",
          profissional: "",
          estabelecimento: tenant.name,
          data: "",
          hora: "",
          valor: "",
          link: `${(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "")}/${tenant.slug}`,
          avaliacao: "",
        });
      }
      break;
    }
    case "confirmation":
    case "reminder_24h":
    case "reminder":
    case "reschedule":
    case "cancellation":
    case "post_service": {
      const templateKey = job.kind;
      const template = await getMessageTemplate(job.tenantId, templateKey);
      text = renderTemplate(template, { ...templateValues(appt, tenant, appointmentLink), avaliacao: appt.google_review_url });
      break;
    }
    case "response": {
      const responseKey = {
        confirm: "response_confirm",
        reschedule: "response_reschedule",
        cancellation: "response_cancellation",
        invalid: "response_invalid",
      }[job.responseType || "invalid"] as import("../lib/whatsapp-template").WhatsAppTemplateKey;
      const template = await getMessageTemplate(job.tenantId, responseKey);
      text = renderTemplate(template, templateValues(appt, tenant, appointmentLink));
      break;
    }
  }

  if (job.kind === "response") {
    const expectedStatus = { confirm: "CONFIRMED", reschedule: "RESCHEDULE", cancellation: "CANCELLED", invalid: "PENDING" }[job.responseType || "invalid"];
    const expectedAppointmentStatus = job.responseType === "cancellation" ? "cancelled" : "confirmed";
    const eligible = await pool.query(`SELECT 1 FROM appointments
      WHERE id=$1 AND tenant_id=$2 AND status=$3 AND reminder_response_status=$4
        AND start_at>clock_timestamp()`,[job.appointmentId,job.tenantId,expectedAppointmentStatus,expectedStatus]);
    if (!eligible.rowCount) return "skipped" as const;
  }

  const reservationKey = job.outboxId || job.reengagementEventId || `${job.tenantId}:${job.kind}:${job.appointmentId || "none"}:${job.responseType || ""}`;
  if (job.kind === "chatbot") {
    const latest = await pool.query(`SELECT c.enabled,v.status FROM chatbot_settings c
      LEFT JOIN chatbot_conversations v ON v.tenant_id=c.tenant_id AND v.contact=$2
      WHERE c.tenant_id=$1`, [job.tenantId, recipient]);
    if ((!job.manual && !latest.rows[0]?.enabled) ||
      (job.manual ? latest.rows[0]?.status !== "human" : latest.rows[0]?.status === "human")) return "skipped" as const;
  }
  const quota=await reserveQuota(job.tenantId,job.priority,reservationKey);
  if (!quota.allowed) {
    if (quota.reason === "ALREADY_COMMITTED") {
      if (job.kind === "reengagement" && reengagement?.event_id) {
        await pool.query(`UPDATE whatsapp_reengagement_events SET status='SENT',sent_at=COALESCE(sent_at,NOW()),updated_at=NOW() WHERE id=$1`, [reengagement.event_id]).catch(()=>{});
      }
      return "sent" as const;
    }
    await logMessage({tenantId:job.tenantId,appointmentId:job.appointmentId,template:job.kind,recipient,content:text,status:"BLOQUEADA_LIMITE"});
    if (job.kind === "reengagement" && reengagement?.event_id) {
      await pool.query(
        `UPDATE whatsapp_reengagement_events
            SET status='FAILED',updated_at=NOW(),error_message='Limite mensal de WhatsApp atingido'
          WHERE id=$1`,
        [reengagement.event_id]
      );
    }
    return "blocked_quota" as const;
  }
  let result: any;
  if (job.kind === "response") {
    const expectedStatus = { confirm: "CONFIRMED", reschedule: "RESCHEDULE", cancellation: "CANCELLED", invalid: "PENDING" }[job.responseType || "invalid"];
    const expectedAppointmentStatus = job.responseType === "cancellation" ? "cancelled" : "confirmed";
    let stillOpen;
    try {
      stillOpen = await pool.query(`SELECT 1 FROM appointments
        WHERE id=$1 AND tenant_id=$2 AND status=$3 AND reminder_response_status=$4
          AND start_at>clock_timestamp()`,[job.appointmentId,job.tenantId,expectedAppointmentStatus,expectedStatus]);
    } catch (error) {
      await releaseQuota(quota.cycleId!,reservationKey);
      throw error;
    }
    if (!stillOpen.rowCount) {
      await releaseQuota(quota.cycleId!,reservationKey);
      return "skipped" as const;
    }
  }
  try {
    result=await enviarMensagem(creds.instanceName,creds.instanceToken,recipient,text);
  } catch(error:any) {
    instanceStateCache.delete(creds.instanceName);
    await releaseQuota(quota.cycleId!,reservationKey);
    await pool.query(`UPDATE tenants SET whatsapp_last_error=$2,whatsapp_status_updated_at=NOW() WHERE id=$1`,[job.tenantId,String(error?.message||error)]).catch(()=>{});
    await logMessage({tenantId:job.tenantId,appointmentId:job.appointmentId,template:job.kind,recipient,content:text,status:"FAILED",error:error?.message||String(error)}).catch(()=>{});
    if (job.kind==="reengagement" && reengagement?.event_id) {
      await pool.query(`UPDATE whatsapp_reengagement_events SET status='FAILED',updated_at=NOW(),recipient=$2,content=$3,error_message=$4 WHERE id=$1`, [reengagement.event_id, recipient, text, String(error?.message||error)]).catch(()=>{});
    }
    if (job.kind==="reminder") await pool.query(`UPDATE appointments SET reminder_lock_at=NULL,last_reminder_status='FAILED',whatsapp_last_error=$2 WHERE id=$1`,[appt.id,String(error?.message||error)]).catch(()=>{});
    if (job.kind==="reminder_24h") await pool.query(`UPDATE appointments SET reminder_24h_lock_at=NULL,whatsapp_last_error=$2 WHERE id=$1`,[appt.id,String(error?.message||error)]).catch(()=>{});
    if (job.kind==="post_service") await pool.query(`UPDATE appointments SET post_service_lock_at=NULL,whatsapp_last_error=$2 WHERE id=$1`,[appt.id,String(error?.message||error)]).catch(()=>{});
    throw error;
  }

  // A 2xx response means Evolution accepted the message. From this point,
  // database bookkeeping failures must not make BullMQ send the same text a
  // second time. We retain the reservation conservatively if quota commit
  // itself cannot be persisted.
  const providerId=result?.key?.id || result?.data?.key?.id;
  try {
    const committed=await commitQuota(quota.cycleId!,reservationKey);
    const pct=Number(committed?.used_messages||0)/Number(committed?.limit_messages||1);
    const alerts:string[]=[];
    if(pct>=.8 && !committed?.warning_80_sent_at){await pool.query(`UPDATE whatsapp_message_cycles SET warning_80_sent_at=NOW() WHERE id=$1`,[quota.cycleId]);alerts.push("80");}
    if(pct>=1 && !committed?.warning_100_sent_at){await pool.query(`UPDATE whatsapp_message_cycles SET warning_100_sent_at=NOW() WHERE id=$1`,[quota.cycleId]);alerts.push("100");}
    if(alerts.length){const {rows:owners}=await pool.query(`SELECT u.name,u.email FROM tenant_members m JOIN account_users u ON u.id=m.user_id WHERE m.tenant_id=$1 AND m.role='owner' AND m.is_active=true AND u.is_active=true AND u.email_verified=true LIMIT 1`,[job.tenantId]);const owner=owners[0];if(owner)for(const alert of alerts)sendWhatsAppQuotaAlertEmail({to:owner.email,name:owner.name,tenantSlug:tenant.slug,tenantName:tenant.name,used:committed.used_messages,limit:committed.limit_messages,renewalDate:new Date(committed.cycle_ends_at).toLocaleDateString("pt-BR",{timeZone:tenant.timezone}),percent:alert==="100"?100:80}).catch(console.error);}
    await logMessage({tenantId:job.tenantId,appointmentId:job.appointmentId,template:job.kind,recipient,content:text,status:"SENT",providerMessageId:providerId});
    if (job.kind==="reengagement" && reengagement?.event_id) {
      await pool.query(`UPDATE whatsapp_reengagement_events SET status='SENT',sent_at=NOW(),updated_at=NOW(),recipient=$2,content=$3,error_message=NULL WHERE id=$1`, [reengagement.event_id, recipient, text]);
    }
    if (job.kind==="confirmation") await pool.query(`UPDATE appointments SET whatsapp_confirmation_sent=true,whatsapp_confirmation_sent_at=NOW(),whatsapp_confirmation_lock_at=NULL,whatsapp_last_error=NULL WHERE id=$1`,[appt.id]);
    if (job.kind==="reminder") await pool.query(`UPDATE appointments SET reminder_sent=true,reminder_sent_at=NOW(),last_reminder_status='SENT',reminder_response_status=COALESCE(reminder_response_status,'PENDING'),reminder_lock_at=NULL,whatsapp_last_error=NULL WHERE id=$1`,[appt.id]);
    if (job.kind==="reminder_24h") await pool.query(`UPDATE appointments SET reminder_24h_sent=true,reminder_24h_sent_at=NOW(),reminder_24h_lock_at=NULL,reminder_response_status=COALESCE(reminder_response_status,'PENDING'),whatsapp_last_error=NULL WHERE id=$1`,[appt.id]);
    if (job.kind==="post_service") await pool.query(`UPDATE appointments SET post_service_sent=true,post_service_sent_at=NOW(),post_service_lock_at=NULL,whatsapp_last_error=NULL WHERE id=$1`,[appt.id]);
  } catch(error:any) {
    console.error("[WhatsApp] provider accepted message but local bookkeeping failed", {
      tenantId: job.tenantId, appointmentId: job.appointmentId, kind: job.kind,
      providerMessageId: providerId, error: String(error?.message || error),
    });
  }
  return "sent" as const;
}
