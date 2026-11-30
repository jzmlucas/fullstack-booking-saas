import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const center = readFileSync("components/feedback/notification-center/NotificationCenter.tsx", "utf8");
const layout = readFileSync("app/painel/layout.tsx", "utf8");
const route = readFileSync("app/api/painel/notifications/route.ts", "utf8");

assert.equal((center.match(/<section id="panel-notification-list"/g) || []).length, 1,
  "O sino deve abrir apenas uma lista de notificações.");
assert.match(center, /if \(!tenantSlug \|\| !activePlacement\) return;/,
  "Apenas o cabeçalho visível deve consultar notificações.");
assert.match(layout, /placement="mobile"/);
assert.match(layout, /placement="desktop"/);
assert.match(route, /ORDER BY pn\.created_at DESC/);
assert.match(route, /AND pn\.created_at > \$\$\{baseParams\.length \+ 1\}/);
assert.match(route, /"pn\.tenant_id = \$1"/,
  "A busca das notificações precisa continuar limitada ao estabelecimento autenticado.");
assert.match(route, /JOIN appointments a ON a\.id = pn\.appointment_id AND a\.tenant_id = pn\.tenant_id/,
  "O agendamento da notificação deve pertencer ao mesmo estabelecimento.");

console.log("PASS: uma lista por sino e consultas ordenadas pela data da notificação.");
