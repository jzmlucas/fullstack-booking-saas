import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve("app/api");
const files = fs.readdirSync(root, { recursive: true })
  .filter((entry) => typeof entry === "string" && entry.endsWith("route.ts"));
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const publicOrSpecialPanelRoutes = new Set([
  "painel/auth/route.ts",
  "painel/bootstrap-demo/route.ts",
  "painel/demo/start/route.ts",
  "painel/demo/cleanup/route.ts",
]);
let panelRoutes = 0;
for (const file of files) {
  const relative = file.replaceAll("\\", "/");
  if (relative.startsWith("painel/")) {
    panelRoutes++;
    const source = read(file);
    if (publicOrSpecialPanelRoutes.has(relative)) continue;
    assert.match(source, /requireAuth\(/, `${relative} must enforce panel authentication`);
  }
  if (relative.startsWith("conta/")) {
    assert.match(read(file), /requireAccount\(/, `${relative} must enforce account authentication`);
  }
}

assert.ok(panelRoutes > 50, "route inventory should cover the current private API surface");
assert.match(read("painel/auth/route.ts"), /checkAuthRateLimit/, "login route has auth-specific throttling");
assert.match(read("painel/bootstrap-demo/route.ts"), /INTERNAL_CRON_SECRET/, "demo bootstrap requires an internal secret");
assert.match(read("painel/demo/start/route.ts"), /RATE_LIMITS\.demo/, "public demo creation is rate limited");
assert.match(read("painel/demo/cleanup/route.ts"), /INTERNAL_CRON_SECRET/, "demo cleanup requires an internal secret");

console.log(`Private route authentication coverage: PASS (${panelRoutes} panel routes and account APIs)`);
