import assert from "node:assert/strict";
import fs from "node:fs";
import { inboundWhatsAppText, individualLidFromMessageKey, individualPhoneFromJid, individualPhoneFromMessageKey, isNonIndividualMessageKey, normalizeIndividualDestination, quotedWhatsAppMessageId, reminderResponseOption } from "../lib/whatsapp-policy.ts";

const webhookRoute = fs.readFileSync(new URL("../app/api/whatsapp/webhook/route.ts", import.meta.url), "utf8");
assert.match(webhookRoute, /SELECT \$1,\$2::varchar,'TEXT',\$3,\$4,\$5::varchar,'RECEIVED',\$6\s+WHERE NOT EXISTS \(SELECT 1 FROM whatsapp_messages WHERE tenant_id=\$1 AND provider_message_id=\$5::varchar/, "inbound provider ID must have one PostgreSQL type in insert and dedupe lookup");

assert.equal(individualPhoneFromJid("5511999999999@s.whatsapp.net"), "5511999999999");
assert.equal(individualPhoneFromJid("5511999999999:4@s.whatsapp.net"), "5511999999999");
for (const jid of ["123456789-987654321@g.us", "status@broadcast", "5511999999999@broadcast", "newsletter-123@newsletter", "5511999999999@lid", "5511999999999", null, {}]) {
  assert.equal(individualPhoneFromJid(jid), null, `must reject non-individual address ${String(jid)}`);
}
assert.equal(individualPhoneFromMessageKey({remoteJid:"123456789012345@lid",remoteJidAlt:"5511999999999@s.whatsapp.net"}),"5511999999999");
assert.equal(individualPhoneFromMessageKey({remoteJid:"123456789012345@lid"}),null,"an opaque LID is not a phone number");
assert.equal(individualLidFromMessageKey({remoteJid:"123456789012345@lid"}),"123456789012345@lid");
assert.equal(individualLidFromMessageKey({remoteJid:"5511999999999@s.whatsapp.net",remoteJidAlt:"123456789012345@lid"}),"123456789012345@lid");
assert.equal(individualLidFromMessageKey({remoteJid:"123456789-456@g.us"}),null);
assert.equal(isNonIndividualMessageKey({remoteJid:"5511999999999@s.whatsapp.net",participant:""}),false,"Evolution's empty participant is still a direct chat");
assert.equal(isNonIndividualMessageKey({remoteJid:"123456789012345@lid",remoteJidAlt:"5511999999999@s.whatsapp.net",participant:""}),false);
for (const key of [
  {remoteJid:"123456789-456@g.us",remoteJidAlt:"5511999999999@s.whatsapp.net",participant:""},
  {remoteJid:"5511999999999@s.whatsapp.net",participant:"5511888888888@s.whatsapp.net"},
  {remoteJid:"status@broadcast",remoteJidAlt:"5511999999999@s.whatsapp.net"},
  {remoteJid:"newsletter-123@newsletter",remoteJidAlt:"5511999999999@s.whatsapp.net"},
]) assert.equal(isNonIndividualMessageKey(key),true,"non-user traffic must stay blocked");
assert.equal(quotedWhatsAppMessageId({extendedTextMessage:{text:"1",contextInfo:{stanzaId:"outbound-reminder-id"}}}),"outbound-reminder-id");
assert.equal(quotedWhatsAppMessageId({conversation:"1"}),null);
assert.equal(inboundWhatsAppText({protocolMessage:{type:0},enc:{type:"pkmsg",payload:"redacted"}}),"", "encrypted protocol stanzas are not inbound user text");
assert.equal(inboundWhatsAppText({conversation:"Oi, gostaria de agendar"}),"Oi, gostaria de agendar", "ordinary inbound text remains processable");
assert.equal(inboundWhatsAppText({conversation:"Boa tarde",messageContextInfo:{deviceListMetadataVersion:2}}),"Boa tarde", "Evolution context metadata must not hide user text");
for(const option of ["1","2","3"])assert.equal(reminderResponseOption(option),option);

assert.equal(normalizeIndividualDestination("+55 (11) 99999-9999"), "5511999999999");
assert.equal(normalizeIndividualDestination("12 991073888"), "5512991073888", "DDD 12 plus the full 9-digit mobile number must be preserved before adding country code");
assert.equal(normalizeIndividualDestination("+55 12 991073888"), "5512991073888", "explicit country code must not truncate the national number");
const signupForm = fs.readFileSync(new URL("../components/features/auth/registration-form/utils.ts", import.meta.url), "utf8");
assert.match(signupForm, /digits\.startsWith\("55"\).*?digits\.length === 12 \|\| digits\.length === 13/s, "signup accepts a pasted +55 phone without slicing off its final digits");
const phoneRoute = fs.readFileSync(new URL("../app/api/painel/whatsapp/phone/route.ts", import.meta.url), "utf8");
assert.doesNotMatch(phoneRoute, /export async function PUT/, "the Evolution-reported phone cannot be edited manually");
assert.match(phoneRoute, /whatsapp_phone='', whatsapp_status='DESCONECTADO'/, "removing the WhatsApp phone clears configuration and disconnects it");
const publicCatalog = fs.readFileSync(new URL("../app/api/public/[slug]/catalog/route.ts", import.meta.url), "utf8");
assert.match(publicCatalog, /whatsapp_phone/, "public agenda catalog exposes the configured WhatsApp number");
const webhook = fs.readFileSync(new URL("../app/api/whatsapp/webhook/route.ts", import.meta.url), "utf8");
assert.match(webhook, /individualPhoneFromJid\(data\.wuid\)/, "the connected phone comes from Evolution's connection event");
assert.match(webhook, /whatsapp_phone=COALESCE\(\$4(?:::varchar)?,whatsapp_phone\)/, "the Evolution-reported phone is persisted on connection");
const whatsappPage = fs.readFileSync(new URL("../app/painel/[tenantSlug]/whatsapp/page.tsx", import.meta.url), "utf8");
assert.match(whatsappPage, /readOnly aria-readonly="true"/, "the registered Evolution phone is displayed read-only");
for (const destination of ["123456789-987654321@g.us", "5511999999999@s.whatsapp.net", "status@broadcast", "5511999999999@lid", "abc5511999999999", "123", null]) {
  assert.throws(() => normalizeIndividualDestination(destination), `must reject outbound destination ${String(destination)}`);
}

const route = fs.readFileSync(new URL("../app/api/whatsapp/webhook/route.ts", import.meta.url), "utf8");
const groupGuard = route.indexOf('if(event==="MESSAGES_UPSERT"&&isNonIndividualMessageKey(key))');
const tenantLookup = route.indexOf("SELECT id,slug FROM tenants WHERE whatsapp_instance_name=$1");
assert.ok(groupGuard >= 0 && groupGuard < tenantLookup, "group/non-user guard runs before any tenant lookup");
assert.match(route, /isNonIndividualMessageKey\(key\)/, "group participant metadata is rejected even if an alternate user JID is present");
assert.match(route, /ON CONFLICT\(tenant_id,provider_message_id\)/, "inbound events are claimed idempotently");
assert.match(route, /status='failed'/, "failed inbound events can be retried");
assert.match(route, /ignored:"unsupported_message_type"/, "non-text user stanzas are acknowledged without entering chatbot processing");
assert.match(route, /SELECT \$1,\$2::varchar,'TEXT'.*direction=\$2::varchar/s, "message direction parameter is explicitly varchar at both SQL uses");
assert.match(route, /whatsapp_status=\$2::varchar.*CASE WHEN \$2::varchar='CONECTADO'/s, "connection webhook status parameter stays varchar across SQL expressions");
assert.match(route, /inboundResponseJobId\(tenant\.id,messageId,/, "response jobs use a deterministic idempotency key");
assert.match(route, /candidates\.length===1/, "a standalone answer cannot select one of multiple appointments");
assert.match(route, /start_at>clock_timestamp\(\)/, "response updates recheck the appointment deadline");
assert.match(route, /insertWhatsAppResponseOutbox/, "the response and its outbox intent are committed together");
assert.match(route, /MAX_WEBHOOK_BODY_BYTES/, "webhook body size is bounded");
assert.match(route, /\[WhatsApp webhook\] request received/, "webhook ingress is observable before authentication or database work");
assert.match(route, /reason:"invalid_secret"/, "rejected webhook secrets are distinguishable without logging credential values");
assert.match(route, /CASE \$3::varchar WHEN 'SENT'.*THEN \$3::varchar/s, "message status parameter has a stable varchar type across update expressions");
assert.match(route, /createHash\("sha256"\)/, "webhook secret comparison uses fixed-size digests");
const migration = fs.readFileSync(new URL("../db/migrations/001_initial_schema.sql", import.meta.url), "utf8");
assert.match(migration, /PRIMARY KEY \(tenant_id, provider_message_id\)/, "inbox deduplication is tenant scoped");
const mappingMigration = fs.readFileSync(new URL("../db/migrations/001_initial_schema.sql", import.meta.url), "utf8");
assert.match(mappingMigration, /PRIMARY KEY \(tenant_id, lid\)/, "LID mappings are scoped to an establishment");
assert.match(mappingMigration, /ADD COLUMN IF NOT EXISTS outcome/, "inbound processing reasons are persisted");
const schema = fs.readFileSync(new URL("../schema.sql", import.meta.url), "utf8");
assert.match(schema, /CREATE TABLE IF NOT EXISTS whatsapp_inbound_events/, "standalone schema includes the inbox table");
const worker = ["../worker/index.ts", "../worker/maintenance.ts", "../worker/tasks/appointment-messaging.ts", "../worker/tasks/account-maintenance.ts", "../worker/tasks/whatsapp-outbox.ts"]
  .map((file) => fs.readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
assert.match(worker, /UPDATE tenants SET whatsapp_status=\$2::varchar/, "worker status reconciliation declares the varchar parameter type");
const messageWorker = fs.readFileSync(new URL("../worker/messages.ts", import.meta.url), "utf8");
assert.match(messageWorker, /provider_message_id=\$6::varchar/, "outbound message log uses a consistent provider ID type");
assert.match(worker, /INTERVAL '180 days'/, "inbox idempotency records have bounded retention");
assert.match(worker, /whatsapp-inbox-retention/, "inbox retention cleanup is monitored in worker logs");
const messages = fs.readFileSync(new URL("../worker/messages.ts", import.meta.url), "utf8");
assert.match(messages, /reminder_response_status=COALESCE\(reminder_response_status,'PENDING'\)/, "a later reminder preserves an existing answer");
assert.match(messages, /start_at>clock_timestamp\(\)/, "late reply jobs are discarded before sending");
const booking = ["../lib/core/booking-engine.ts", "../lib/core/booking-engine/shared.ts", "../lib/core/booking-engine/holds.ts", "../lib/core/booking-engine/confirmation.ts", "../lib/core/booking-engine/rescheduling.ts", "../lib/core/booking-engine/staff-appointments.ts"]
  .map((file) => fs.readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
assert.match(booking, /reminderAppointmentId/, "cancellation is bound to the selected reminder appointment");
assert.match(booking, /start_at>clock_timestamp\(\)/, "cancellation checks the deadline under the appointment lock");

console.log("WhatsApp individual-user isolation and idempotency: PASS");
