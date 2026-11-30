import { enforceRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { pool } from "@/lib/db";
import { enqueueWhatsApp, insertWhatsAppResponseOutbox, publishWhatsAppOutbox } from "@/lib/whatsapp-jobs";
import { BookingEngine } from "@/lib/core/booking-engine";
import { askChatbot } from "@/lib/chatbot-ai";
import { inboundWhatsAppText, individualLidFromMessageKey, individualPhoneFromJid, individualPhoneFromMessageKey, isNonIndividualMessageKey, normalizeIndividualDestination, quotedWhatsAppMessageId, reminderResponseOption } from "@/lib/whatsapp-policy";

const MAX_PROVIDER_MESSAGE_ID_LENGTH = 120;
const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

function validSecret(request: NextRequest) {
  const expected=process.env.EVOLUTION_WEBHOOK_SECRET||"";
  const got=request.headers.get("x-evolution-secret")||request.headers.get("x-webhook-secret")||"";
  if (!expected || !got || got.length > 512) return false;
  const actualDigest=crypto.createHash("sha256").update(got).digest();
  const expectedDigest=crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(actualDigest,expectedDigest);
}
function mapStatus(value:string) { if(value==="open")return"CONECTADO"; if(value==="connecting")return"AGUARDANDO_CONEXAO"; if(value==="close"||value==="refused")return"DESCONECTADO"; return"ERRO"; }
function normalizeEvent(value: unknown): string {
 return typeof value === "string" ? value.trim().toUpperCase().replace(/[.-]+/g, "_") : "";
}
export async function POST(request:NextRequest){
 const requestId=request.headers.get("x-request-id")||"unassigned";
 console.info("[WhatsApp webhook] request received",{requestId});
 const rate = await enforceRateLimit(request, RATE_LIMITS.webhook);
 if (!rate.allowed) {
  console.warn("[WhatsApp webhook] rejected",{requestId,reason:"rate_limited"});
  return rateLimitResponse(rate);
 }
 if(!validSecret(request)){
  console.warn("[WhatsApp webhook] rejected",{requestId,reason:"invalid_secret"});
  return NextResponse.json({error:"Unauthorized"},{status:401});
 }
 const contentLength=request.headers.get("content-length");
 if(contentLength&&(!/^\d+$/.test(contentLength)||Number(contentLength)>MAX_WEBHOOK_BODY_BYTES))return NextResponse.json({error:"Payload too large"},{status:413});
 const raw=await request.text();
 if(Buffer.byteLength(raw,"utf8")>MAX_WEBHOOK_BODY_BYTES)return NextResponse.json({error:"Payload too large"},{status:413});
 let body:any;
 try{body=JSON.parse(raw)}catch{return NextResponse.json({error:"Invalid JSON"},{status:400})}
 if(!body||typeof body!=="object"||!pool)return NextResponse.json({ok:true});
 const event=normalizeEvent(body.event||body.type);
 console.info("[WhatsApp webhook] authorized event",{requestId,event:event||"unknown"});
 const data=body.data||body;
 const key=data?.key||{};
 const directPhone=event==="MESSAGES_UPSERT"?individualPhoneFromMessageKey(key):null;
 const lid=event==="MESSAGES_UPSERT"?individualLidFromMessageKey(key):null;
 // Reject non-user traffic before even resolving the instance against the DB.
 if(event==="MESSAGES_UPSERT"&&isNonIndividualMessageKey(key))return NextResponse.json({ok:true,ignored:"non_individual"});
 const instance=String(body.instance||body.instanceName||body.data?.instance?.instanceName||"");
 if(!instance)return NextResponse.json({ok:true});
 const {rows}=await pool.query(`SELECT id,slug,COALESCE(is_demo,false) AS is_demo FROM tenants WHERE whatsapp_instance_name=$1 LIMIT 1`,[instance]); const tenant=rows[0]; if(!tenant)return NextResponse.json({ok:true});
 if(event==="CONNECTION_UPDATE"){
  const state=String(body.data?.state||body.data?.connection||body.state||"");
  const connectedPhone=mapStatus(state)==="CONECTADO"?(individualPhoneFromJid(data.wuid)||individualPhoneFromJid(data.ownerJid)):null;
  await pool.query(`UPDATE tenants SET whatsapp_status=$2::varchar,whatsapp_status_updated_at=NOW(),whatsapp_connected_at=CASE WHEN $2::varchar='CONECTADO'::varchar THEN NOW() ELSE whatsapp_connected_at END,whatsapp_last_error=CASE WHEN $2::varchar='ERRO'::varchar THEN $3::varchar ELSE NULL END,whatsapp_phone=COALESCE($4::varchar,whatsapp_phone) WHERE id=$1`,[tenant.id,mapStatus(state),state||null,connectedPhone]);
 }
 if(event==="QRCODE_UPDATED")await pool.query(`UPDATE tenants SET whatsapp_status='AGUARDANDO_CONEXAO',whatsapp_status_updated_at=NOW(),whatsapp_last_error=NULL WHERE id=$1`,[tenant.id]);
 if(event==="MESSAGES_UPDATE"){
  const providerMessageId=String(data.keyId||data.messageId||data.key?.id||data.id||"").trim();
  const rawStatus=String(data.status||data.update?.status||data.data?.status||"").toUpperCase();
  const status=({SERVER_ACK:"SENT",DELIVERY_ACK:"DELIVERED",DELIVERED:"DELIVERED",READ:"READ",PLAYED:"PLAYED",ERROR:"FAILED"} as Record<string,string>)[rawStatus]
    || ({"1":"SENT","2":"DELIVERED","3":"READ","4":"PLAYED","0":"FAILED"} as Record<string,string>)[rawStatus];
  if(providerMessageId&&providerMessageId.length<=MAX_PROVIDER_MESSAGE_ID_LENGTH&&status){
   const metadata=JSON.stringify({event:"MESSAGES_UPDATE",rawStatus,data});
   const {rowCount}=await pool.query(
    `UPDATE whatsapp_messages
        SET status=CASE WHEN CASE status WHEN 'SENT' THEN 1 WHEN 'DELIVERED' THEN 2 WHEN 'READ' THEN 3 WHEN 'PLAYED' THEN 4 WHEN 'FAILED' THEN 0 ELSE -1 END
                              <= CASE $3::varchar WHEN 'SENT' THEN 1 WHEN 'DELIVERED' THEN 2 WHEN 'READ' THEN 3 WHEN 'PLAYED' THEN 4 WHEN 'FAILED' THEN 0 ELSE -1 END
                       THEN $3::varchar ELSE status END,
            error_message=CASE WHEN $3::varchar='FAILED' THEN COALESCE($4::text,error_message) ELSE error_message END,
            metadata=metadata||$5::jsonb
      WHERE tenant_id=$1 AND direction='OUT' AND provider_message_id=$2`,
    [tenant.id,providerMessageId,status,typeof data.error==="string"?data.error.slice(0,500):null,metadata]
   );
   if(!rowCount){
    await pool.query(
     `INSERT INTO whatsapp_provider_message_updates(tenant_id,provider_message_id,status,metadata)
      VALUES($1,$2,$3,$4::jsonb)
      ON CONFLICT(tenant_id,provider_message_id) DO UPDATE
        SET status=CASE
              WHEN CASE whatsapp_provider_message_updates.status WHEN 'SENT' THEN 1 WHEN 'DELIVERED' THEN 2 WHEN 'READ' THEN 3 WHEN 'PLAYED' THEN 4 WHEN 'FAILED' THEN 0 ELSE -1 END
                   <= CASE EXCLUDED.status WHEN 'SENT' THEN 1 WHEN 'DELIVERED' THEN 2 WHEN 'READ' THEN 3 WHEN 'PLAYED' THEN 4 WHEN 'FAILED' THEN 0 ELSE -1 END
              THEN EXCLUDED.status ELSE whatsapp_provider_message_updates.status END,
            metadata=whatsapp_provider_message_updates.metadata||EXCLUDED.metadata,
            updated_at=NOW()`,
     [tenant.id,providerMessageId,status,metadata]
    );
   }
  }
  return NextResponse.json({ok:true});
 }
 if(event==="MESSAGES_UPSERT"){
  if(tenant.is_demo)return NextResponse.json({ok:true,ignored:"demo_tenant"});
  // The early guard above ensures only individual user JIDs or opaque LIDs reach this block.
  const messageId=typeof key.id==="string"?key.id.trim():"";
  if(!messageId||messageId.length>MAX_PROVIDER_MESSAGE_ID_LENGTH)return NextResponse.json({ok:true,ignored:"invalid_message_id"});
  const fromMe=Boolean(key.fromMe);
  const text=inboundWhatsAppText(data.message);
  if (!text && !fromMe) {
   console.info("[WhatsApp inbound] ignored", {tenantId:tenant.id,reason:"unsupported_message_type",messageId});
   return NextResponse.json({ok:true,ignored:"unsupported_message_type"});
  }
  const claim=await pool.query(
    `INSERT INTO whatsapp_inbound_events(tenant_id,provider_message_id,status)
     VALUES($1,$2,'processing')
     ON CONFLICT(tenant_id,provider_message_id) DO UPDATE
       SET status='processing',updated_at=NOW()
       WHERE whatsapp_inbound_events.status='failed'
          OR (whatsapp_inbound_events.status='processing' AND whatsapp_inbound_events.updated_at < NOW()-INTERVAL '5 minutes')
     RETURNING provider_message_id`,
    [tenant.id,messageId]
  );
  if(!claim.rowCount)return NextResponse.json({ok:true,duplicate:true});
  try {
  let remote=directPhone;
  let outcome="ignored";
  if(lid&&directPhone){
   const mapping=await pool.query(`INSERT INTO whatsapp_lid_phone_mappings(tenant_id,lid,phone)
     VALUES($1,$2,$3) ON CONFLICT(tenant_id,lid) DO UPDATE
     SET observed_at=NOW() WHERE whatsapp_lid_phone_mappings.phone=EXCLUDED.phone RETURNING phone`,[tenant.id,lid,directPhone]);
   if(!mapping.rowCount){ remote=null; outcome="conflicting_lid_mapping"; }
  }else if(lid){
   const mapping=await pool.query(`SELECT phone FROM whatsapp_lid_phone_mappings WHERE tenant_id=$1 AND lid=$2`,[tenant.id,lid]);
   remote=mapping.rows[0]?.phone||null;
  }
  await pool.query(`INSERT INTO whatsapp_messages(tenant_id,direction,message_type,recipient,content,provider_message_id,status,metadata)
    SELECT $1,$2::varchar,'TEXT',$3,$4,$5::varchar,'RECEIVED',$6
     WHERE NOT EXISTS (SELECT 1 FROM whatsapp_messages WHERE tenant_id=$1 AND provider_message_id=$5::varchar AND direction=$2::varchar)`,
    [tenant.id,fromMe?"OUT":"IN",remote,text||null,messageId,JSON.stringify({event:"MESSAGES_UPSERT",messageId,fromMe})]);
  if (fromMe && remote && text) {
    const automated = await pool.query(`SELECT 1 FROM whatsapp_messages WHERE tenant_id=$1 AND direction='OUT'
      AND provider_message_id=$2 AND template='chatbot' LIMIT 1`, [tenant.id, messageId]);
    if (!automated.rowCount) {
      await pool.query(`INSERT INTO chatbot_conversations(tenant_id,contact,status,last_interaction_at)
        VALUES($1,$2,'human',NOW()) ON CONFLICT(tenant_id,contact) DO UPDATE
        SET status='human',pending_action=NULL,last_interaction_at=NOW()`, [tenant.id, normalizeIndividualDestination(remote)]);
    }
  }
  if(!fromMe&&text&&outcome!=="conflicting_lid_mapping"){
   const chatbotPending = remote ? await pool.query(`SELECT 1 FROM chatbot_conversations
     WHERE tenant_id=$1 AND contact=$2 AND pending_action IS NOT NULL AND status='bot' LIMIT 1`,
     [tenant.id, normalizeIndividualDestination(remote)]) : null;
   if (!chatbotPending?.rowCount) {
   const quoteId=quotedWhatsAppMessageId(data.message);
   let quotedAppointmentId:string|null=null;
   if(quoteId){
    const quoted=await pool.query(`SELECT appointment_id,recipient FROM whatsapp_messages
      WHERE tenant_id=$1 AND direction='OUT' AND template IN ('reminder','reminder_24h')
        AND provider_message_id=$2 AND appointment_id IS NOT NULL LIMIT 2`,[tenant.id,quoteId]);
    const sent=quoted.rows.length===1?quoted.rows[0]:null;
    let sentPhone:string|null=null;
    if(sent)try{sentPhone=normalizeIndividualDestination(sent.recipient);}catch{sentPhone=null;}
    if(sentPhone&&(!remote||sentPhone===remote)){
     quotedAppointmentId=sent.appointment_id;
     if(!remote)remote=sentPhone;
     if(lid&&remote){
      const mapping=await pool.query(`INSERT INTO whatsapp_lid_phone_mappings(tenant_id,lid,phone)
        VALUES($1,$2,$3) ON CONFLICT(tenant_id,lid) DO UPDATE
        SET observed_at=NOW() WHERE whatsapp_lid_phone_mappings.phone=EXCLUDED.phone RETURNING phone`,[tenant.id,lid,remote]);
      if(!mapping.rowCount){remote=null;outcome="conflicting_lid_mapping";}
     }
    }else outcome="unknown_or_mismatched_quote";
   }
   let candidates:Array<{id:string;cancel_token:string|null}> = [];
   if(outcome!=="unknown_or_mismatched_quote"&&remote){
    const remoteLocalNumber=remote.startsWith("55")?remote.slice(2):remote;
    const result=await pool.query(`SELECT a.id,a.cancel_token FROM appointments a JOIN customers c ON c.id=a.customer_id
      WHERE a.tenant_id=$1 AND c.tenant_id=$1
        AND regexp_replace(c.phone, '[^0-9]', '', 'g') IN ($2,$3)
        AND ($4::uuid IS NULL OR a.id=$4::uuid)
        AND a.status='confirmed' AND a.reminder_response_status='PENDING'
        AND a.start_at>clock_timestamp()
      ORDER BY a.start_at,a.id LIMIT 2`,[tenant.id,remote,remoteLocalNumber,quotedAppointmentId]);
    candidates=result.rows;
   }
   const a=candidates.length===1?candidates[0]:null;
   if(a){
    const option=reminderResponseOption(text);
    if(option==="1"||option==="2"){
     const responseType=option==="1"?"confirm":"reschedule";
     const status=option==="1"?"CONFIRMED":"RESCHEDULE";
     const client=await pool.connect();
     let outboxId:string|null=null;
     try{
      await client.query("BEGIN");
      const updated=await client.query(`UPDATE appointments SET reminder_response_status=$3,updated_at=NOW()
        WHERE id=$1 AND tenant_id=$2 AND status='confirmed' AND reminder_response_status='PENDING'
          AND start_at>clock_timestamp() RETURNING id`,[a.id,tenant.id,status]);
      if(updated.rowCount){
       outboxId=await insertWhatsAppResponseOutbox(client,{tenantId:tenant.id,appointmentId:a.id,kind:"response",responseType,priority:3},inboundResponseJobId(tenant.id,messageId,responseType));
      }
      await client.query("COMMIT");
     }catch(error){await client.query("ROLLBACK").catch(()=>{});throw error;}finally{client.release();}
     if(outboxId){outcome=responseType;await publishWhatsAppOutbox(outboxId);}
     else outcome="expired_or_already_answered";
    }
    else if(option==="3"){
     // Reuse the public cancellation engine: transaction, tenant settings,
     // row locking and idempotency are enforced in one place.
     const result = a.cancel_token
       ? await BookingEngine.cancelAppointment(tenant.id, a.cancel_token, "Solicitado pelo WhatsApp",{reminderAppointmentId:a.id,responseOutboxKey:inboundResponseJobId(tenant.id,messageId,"cancellation")})
       : {success:false};
     if(result.success){
       outcome="cancellation";
       const queued=await pool.query(`SELECT id FROM whatsapp_job_outbox WHERE dedupe_key=$1`,[inboundResponseJobId(tenant.id,messageId,"cancellation")]);
       if(queued.rows[0])await publishWhatsAppOutbox(queued.rows[0].id);
     }else{
       outcome="cancellation_unavailable_or_expired";
     }
    }
    else if(!option){outcome="invalid_option";await enqueueWhatsApp("response",{tenantId:tenant.id,appointmentId:a.id,kind:"response",responseType:"invalid",priority:3},{priority:3,jobId:inboundResponseJobId(tenant.id,messageId,"invalid")});}
   }else if(outcome==="ignored"){
    outcome=!remote?"unresolved_lid":candidates.length>1?"ambiguous_appointment":"no_pending_appointment_or_expired";
   }
   }
  }
  const legacyReminderOutcome = new Set(["confirm", "reschedule", "cancellation", "invalid_option", "unknown_or_mismatched_quote", "conflicting_lid_mapping"]);
  if (!fromMe && text && remote && !legacyReminderOutcome.has(outcome)) {
   const enabled = await pool.query(`SELECT enabled FROM chatbot_settings WHERE tenant_id=$1`, [tenant.id]);
   if (enabled.rows[0]?.enabled === true) {
    const contact = normalizeIndividualDestination(remote);
    const conversation = await pool.query(
     `SELECT status FROM chatbot_conversations WHERE tenant_id=$1 AND contact=$2`,
     [tenant.id, contact],
    );
    if (conversation.rows[0]?.status === "human") {
     outcome = "human_takeover";
    } else {
     const { chatbotInboundQueue } = await import("@/worker/queue");
     await chatbotInboundQueue.add("reply", { tenantId: tenant.id, contact, messageId },
       { jobId: inboundResponseJobId(tenant.id, messageId, "chatbot-inbound") });
     outcome = "chatbot_queued";
    }
   }
  }
  if(!fromMe)console.info("[WhatsApp inbound]",{tenantId:tenant.id,outcome});
  await pool.query(`UPDATE whatsapp_inbound_events SET status='processed',outcome=$3,processed_at=NOW(),updated_at=NOW() WHERE tenant_id=$1 AND provider_message_id=$2`,[tenant.id,messageId,outcome]);
  } catch(error) {
   await pool.query(`UPDATE whatsapp_inbound_events SET status='failed',updated_at=NOW() WHERE tenant_id=$1 AND provider_message_id=$2`,[tenant.id,messageId]).catch(()=>{});
   console.error("[WhatsApp webhook] inbound processing failed",{tenantId:tenant.id,messageId,error:error instanceof Error?error.message:"unknown error"});
   throw error;
  }
 }
 return NextResponse.json({ok:true});
}

function inboundResponseJobId(tenantId: string, messageId: string, responseType: string) {
 return `inbound-${crypto.createHash("sha256").update(`${tenantId}:${messageId}:${responseType}`).digest("hex")}`;
}
