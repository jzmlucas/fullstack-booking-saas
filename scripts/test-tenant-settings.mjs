import fs from "node:fs";
import assert from "node:assert/strict";

const read = (file) => fs.readFileSync(file, "utf8");
const settings = read("lib/tenant-settings.ts");
const plans = read("lib/types.ts");
const workerSource = ["worker/index.ts", "worker/maintenance.ts", "worker/tasks/appointment-messaging.ts", "worker/tasks/account-maintenance.ts", "worker/tasks/whatsapp-outbox.ts"].map(read).join("\n");
const workerMessages = read("worker/messages.ts");
const settingsRoute = read("app/api/painel/settings/route.ts");
const booking = ["lib/core/booking-engine.ts", "lib/core/booking-engine/shared.ts", "lib/core/booking-engine/holds.ts", "lib/core/booking-engine/confirmation.ts", "lib/core/booking-engine/rescheduling.ts", "lib/core/booking-engine/staff-appointments.ts"].map(read).join("\n");
const catalog = read("app/api/public/[slug]/catalog/route.ts");
const manage = read("app/api/public/[slug]/manage/route.ts");
const worker = workerSource;
const publicClient = read("components/features/booking/public-booking/PublicBookingClient.tsx");

const requiredKeys = [
  "online_booking_enabled",
  "show_prices_publicly",
  "show_professional_bios",
  "allow_customer_cancellation",
  "allow_customer_reschedule",
  "collect_customer_email",
  "require_customer_email",
  "whatsapp_reminders_enabled",
  "whatsapp_reengagement_enabled",
  "reminder_hours",
];

for (const key of requiredKeys) assert.match(settings, new RegExp(key), `setting ausente: ${key}`);
const essentialCapabilities = settings.split("essencial: {")[1]?.split("profissional: {")[0] || "";
assert.match(essentialCapabilities, /allow_customer_reschedule:\s*true/, "Essencial deve permitir reagendamento pelo cliente");
assert.match(essentialCapabilities, /whatsapp_reminders_enabled:\s*true/, "Lembretes devem estar disponíveis no Essencial");
assert.match(essentialCapabilities, /reminder_hours:\s*true/, "Configuração de lembretes deve estar disponível no Essencial");
assert.match(essentialCapabilities, /reminder_window:\s*true/, "Régua de lembretes deve estar disponível no Essencial");
assert.match(essentialCapabilities, /post_service_message_enabled:\s*true/, "Pedido de avaliação deve estar disponível no Essencial");
assert.match(essentialCapabilities, /post_service_delay_hours:\s*true/, "Prazo configurável deve estar disponível no Essencial");
assert.match(settings, /profissional:[\s\S]*?post_service_delay_hours:\s*true/, "Prazo configurável deve estar disponível no Profissional");
assert.match(settings, /equipe:[\s\S]*?post_service_delay_hours:\s*true/, "Prazo configurável deve estar disponível na Equipe");
assert.match(settings, /typeof defaultValue === "boolean" \? false : defaultValue/, "Capacidades fora do plano devem ficar efetivamente desligadas");
assert.match(plans, /Todos os recursos do sistema/);
assert.match(plans, /Até 1 profissional/);
assert.match(plans, /300 mensagens de WhatsApp por mês/);
assert.match(settingsRoute, /tenantSettings/);
assert.match(settingsRoute, /PLAN_SETTINGS_CAPABILITIES/);
assert.match(settingsRoute, /SETTINGS_UPDATED/);
assert.match(settingsRoute, /BUSINESS_HOURS_UPDATED/);
assert.match(settingsRoute, /DELETE FROM tenant_business_hours/);
assert.match(booking, /online_booking_enabled/);
assert.match(booking, /allow_customer_reschedule/);
assert.match(booking, /allow_customer_cancellation/);
assert.match(booking, /require_customer_email/);
assert.match(booking, /tenant_settings/);
assert.match(catalog, /show_prices_publicly/);
assert.match(catalog, /show_professional_bios/);
assert.match(manage, /CUSTOMER_CANCELLATION_DISABLED/);
assert.match(manage, /CUSTOMER_RESCHEDULE_DISABLED/);
assert.match(worker, /ts\.whatsapp_reminders_enabled = true/);
assert.match(worker, /ts\.whatsapp_reengagement_enabled = true/);
assert.match(publicClient, /Agendamento online desativado/);
assert.match(publicClient, /collect_customer_email/);
const postServiceScan = workerSource.match(/async function scanPostServiceMessages\(\)[\s\S]*?(?=async function scanReminders\()/)?.[0] || "";
assert.match(postServiceScan, /ts\.post_service_message_enabled = true/, "Pós-atendimento respeita a configuração do estabelecimento");
assert.doesNotMatch(postServiceScan, /t\.plan IN/, "Pedido de avaliação não deve ser limitado por plano");
assert.match(workerSource, /ts\.whatsapp_reengagement_enabled = true/, "Retorno automático deve estar disponível em todos os planos");
assert.doesNotMatch(workerSource, /t\.plan IN \('profissional','equipe'\)/, "Retorno automático não deve ser limitado por plano no agendador");
assert.doesNotMatch(workerSource, /ts\.whatsapp_reminders_enabled = true\s+AND t\.plan IN/, "Lembretes não devem ter bloqueio por plano no agendador");
assert.match(workerMessages, /reminderJob && !appt\.whatsapp_reminders_enabled/, "Fila deve revalidar lembretes após troca de plano");

console.log("PASS: tenant settings are centralized, plan-gated and enforced across panel, public booking and worker flows.");
