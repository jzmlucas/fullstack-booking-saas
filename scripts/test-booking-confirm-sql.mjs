import fs from "node:fs";
import path from "node:path";

const file = path.resolve("lib/core/booking-engine.ts");
const bookingFiles = ["lib/core/booking-engine/shared.ts", "lib/core/booking-engine/holds.ts", "lib/core/booking-engine/confirmation.ts", "lib/core/booking-engine/rescheduling.ts", "lib/core/booking-engine/staff-appointments.ts"];
const source = fs.readFileSync(file, "utf8") + bookingFiles.map((item) => fs.readFileSync(path.resolve(item), "utf8")).join("\n");

const requiredColumns = [
  "ts.online_booking_enabled",
  "ts.collect_customer_email",
  "ts.require_customer_email",
  "ts.whatsapp_reminders_enabled",
  "ts.reminder_hours AS settings_reminder_hours",
];

for (const column of requiredColumns) {
  if (!source.includes(column)) {
    throw new Error(`Coluna esperada não encontrada: ${column}`);
  }
}

const queryStart = source.indexOf("const { rows: holdRows } = await client.query(");
if (queryStart < 0) throw new Error("Query de confirmação do hold não encontrada.");

const queryEnd = source.indexOf("[req.holdId, req.tenantId]", queryStart);
if (queryEnd < 0) throw new Error("Fim da query de confirmação do hold não encontrado.");

const query = source.slice(queryStart, queryEnd);

if (!/LEFT JOIN\s+tenant_settings\s+ts\s+ON\s+ts\.tenant_id\s*=\s*a\.tenant_id/i.test(query)) {
  throw new Error(
    "A query de confirmação referencia tenant_settings (ts), mas não possui o JOIN tenant_settings por tenant_id."
  );
}

if (!/WHERE\s+a\.id\s*=\s*\$1\s+AND\s+a\.tenant_id\s*=\s*\$2/i.test(query)) {
  throw new Error("A query de confirmação perdeu a proteção de tenant_id.");
}

if (!/FOR UPDATE OF a/i.test(query)) {
  throw new Error("A query de confirmação perdeu o lock do appointment.");
}

console.log("PASS: booking confirmation SQL inclui tenant_settings e mantém isolamento/lock.");
