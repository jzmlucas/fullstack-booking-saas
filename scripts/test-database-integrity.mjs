import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const bookingFiles = ["lib/core/booking-engine.ts", "lib/core/booking-engine/shared.ts", "lib/core/booking-engine/holds.ts", "lib/core/booking-engine/confirmation.ts", "lib/core/booking-engine/rescheduling.ts", "lib/core/booking-engine/staff-appointments.ts"];
const booking = bookingFiles.map((file) => fs.readFileSync(path.join(root, file), "utf8")).join("\n");
const appointments = fs.readFileSync(path.join(root, "app/api/painel/appointments/route.ts"), "utf8");
const migration = fs.readFileSync(path.join(root, "db/migrations/001_initial_schema.sql"), "utf8");
const schema = fs.readFileSync(path.join(root, "schema.sql"), "utf8");

const checks = [
  ["manual booking accepts idempotency key", /idempotencyKey\?: string/.test(booking)],
  ["manual booking locks idempotency key before insert", /manual-booking:\$\{req\.tenantId\}:\$\{idempotencyKey\}/.test(booking)],
  ["manual booking replays existing confirmed booking", /IDEMPOTENT_REPLAY/.test(booking)],
  ["appointments route accepts Idempotency-Key", /Idempotency-Key/.test(appointments)],
  ["delete acquires professional lock before row lock", /SELECT id, professional_id[\s\S]*?FROM appointments[\s\S]*?WHERE id = \$1 AND tenant_id = \$2`/.test(booking)],
  ["tenant lead-window constraint", /tenants_lead_window_valid/.test(migration)],
  ["availability range constraint", /availability_rules_valid_range/.test(migration)],
  ["availability break constraint", /availability_rules_break_valid/.test(migration)],
  ["appointment snapshot constraint", /appointments_snapshot_valid/.test(migration)],
  ["time-off GiST index", /idx_time_off_overlap_gist/.test(migration)],
  ["appointment active-range GiST index", /idx_appointments_active_range_gist/.test(migration)],
  ["idempotency unique constraint remains in schema", /UNIQUE\(tenant_id, idempotency_key\)/.test(schema)],
  ["schema mirrors hardening", /tenants_lead_window_valid/.test(schema) && /appointments_snapshot_valid/.test(schema)],
];

let failed = 0;
for (const [name, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
}
if (failed) process.exit(1);
console.log("\nDatabase integrity static suite: PASS");
