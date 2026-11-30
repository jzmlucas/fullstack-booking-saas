import fs from "node:fs";
import path from "node:path";
const ROOT=process.cwd();
const read=p=>fs.readFileSync(path.join(ROOT,p),"utf8");
const assert=(c,m)=>{if(!c)throw new Error(`FAIL: ${m}`);console.log(`PASS: ${m}`)};

const migration=read("db/migrations/001_initial_schema.sql");
assert(migration.includes("whatsapp_reengagement_settings"),"migration cria configurações de reengajamento");
assert(migration.includes("whatsapp_reengagement_events"),"migration cria histórico idempotente de reengajamento");
assert(migration.includes("subscription_cancel_at_period_end"),"migration prepara cancelamento no fim do período");

const hardening=read("db/migrations/001_initial_schema.sql");
assert(hardening.includes("enabled SET DEFAULT false"),"reengajamento fica desligado por padrão");
assert(hardening.includes("UPDATE whatsapp_reengagement_settings"),"tenants existentes têm reengajamento desligado");
assert(hardening.includes("billing_lifecycle_notifications"),"migração cria idempotência de e-mails de cobrança");
const worker=["worker/index.ts","worker/maintenance.ts","worker/tasks/appointment-messaging.ts","worker/tasks/account-maintenance.ts","worker/tasks/whatsapp-outbox.ts"].map(read).join("\n");
assert(worker.includes("canSendWhatsApp"),"worker aplica bloqueio financeiro antes do envio");
assert(worker.includes("scanReengagement"),"worker verifica clientes sem retorno");
assert(worker.includes("status = 'completed'"),"reengajamento usa atendimentos concluídos");
assert(worker.includes('"reengagement"') && worker.includes("jobId: `reengagement-${event.rows[0].id}`"),"worker enfileira mensagens de reengajamento");

const messages=read("worker/messages.ts");
assert(messages.includes('case "reengagement"'),"worker possui template de reengajamento");
assert(messages.includes("reengagementEventId"),"mensagem usa evento idempotente");


const templates=read("db/migrations/001_initial_schema.sql");
assert(templates.includes("whatsapp_message_templates"),"migration cria templates persistentes por estabelecimento");
assert(templates.includes("'reminder_24h'"),"migration cria template específico para lembrete de 24h");
assert(templates.includes("'response_reschedule'"),"migration cria resposta personalizável de reagendamento");
assert(templates.includes("'post_service'"),"migration cria template de pós-atendimento");
const googleReviews=read("db/migrations/001_initial_schema.sql");
assert(googleReviews.includes("google_review_url TEXT"),"migration adiciona link do Google Maps por estabelecimento");
assert(googleReviews.includes("{{avaliacao}}"),"mensagem padrão inclui o link direto de avaliação");
const delayMigration=read("db/migrations/001_initial_schema.sql");
assert(delayMigration.includes("post_service_delay_hours INTEGER NOT NULL DEFAULT 24"),"migration adiciona prazo padrão de 24 horas");
const booking=["lib/core/booking-engine.ts","lib/core/booking-engine/shared.ts","lib/core/booking-engine/holds.ts","lib/core/booking-engine/confirmation.ts","lib/core/booking-engine/rescheduling.ts","lib/core/booking-engine/staff-appointments.ts"].map(read).join("\n");
const autoCompletion=read("lib/appointment-auto-completion.ts");
assert(booking.includes("ts.post_service_delay_hours") && autoCompletion.includes("ts.post_service_delay_hours"),"conclusão manual e automática usam o prazo configurado");
assert(templates.includes("{{link}}"),"migration mantém link do agendamento como placeholder");

const templateLib=read("lib/whatsapp-template.ts");
for (const key of ["confirmation","reminder_24h","reminder","reschedule","cancellation","response_confirm","response_reschedule","response_cancellation","response_invalid","post_service","reengagement"]) {
  assert(templateLib.includes(`"${key}"`),`template ${key} está definido`);
}
assert(templateLib.includes("Link para consultar, reagendar, cancelar ou alterar a preferência de mensagens"),"placeholder de link documenta reagendamento/cancelamento");
assert(templateLib.includes("prazo configurado, contado da conclusão do atendimento"),"template descreve o prazo configurável após a conclusão");

assert(worker.includes("scanReminder24h"),"worker dispara o lembrete de 24 horas");
assert(worker.includes("scanPostServiceMessages"),"worker dispara pós-atendimento");
assert(worker.includes("a.post_service_due_at >= NOW() - INTERVAL '7 days'"),"worker descarta convites de avaliação com mais de sete dias");
assert(worker.includes("NULLIF(BTRIM(ts.google_review_url), '') IS NOT NULL"),"worker exige link de avaliação configurado");
const postServiceScan=worker.match(/async function scanPostServiceMessages\(\)[\s\S]*?(?=async function scanReminders\()/)?.[0] || "";
assert(postServiceScan && !postServiceScan.includes("t.plan IN"),"pedido de avaliação é enviado em todos os planos");
assert(worker.includes("reminder_window = 'DOUBLE_STEP'"),"worker respeita a régua dupla");

const settings=read("app/api/painel/whatsapp/settings/route.ts");
assert(settings.includes("whatsapp_message_templates"),"endpoint persiste os templates");
assert(settings.includes("findUnknownVariables"),"endpoint valida placeholders desconhecidos");
assert(settings.includes("GoogleReviewUrlSchema") && settings.includes("googleReviewUrl"),"endpoint valida e persiste link Google Maps");
assert(settings.includes("const postServiceDelayHours = parsed.data.postServiceDelayHours"),"servidor permite configurar o prazo em todos os planos");

const editor=read("components/features/panel/whatsapp/message-editor/WhatsAppMessageEditor.tsx");
assert(editor.includes("Placeholders disponíveis"),"interface demonstra os placeholders");
assert(editor.includes("Demonstração no WhatsApp"),"interface exibe prévia da mensagem");

const cancel=read("app/api/painel/billing/subscription/route.ts");
assert(cancel.includes('DELETE'),"existe endpoint de cancelamento da assinatura");
assert(cancel.includes("/subscriptions/"),"cancelamento chama o Asaas");

const csp=read("proxy.ts");
assert(csp.includes("x-nonce"),"nonce CSP é propagado");
assert(csp.includes("nonce-${nonce}"),"nonce é usado em script-src");

console.log("\nWhatsApp automation regression suite: PASS");
