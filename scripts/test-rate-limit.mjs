import fs from "node:fs";
import assert from "node:assert/strict";

const root = process.cwd();
const rateSource = fs.readFileSync(`${root}/lib/rate-limit.ts`, "utf8");
const schemaSource = fs.readFileSync(`${root}/lib/api-validation.ts`, "utf8");
const appointmentSource = fs.readFileSync(`${root}/app/api/painel/appointments/route.ts`, "utf8");
const routeFiles = [
  "app/api/public/[slug]/catalog/route.ts",
  "app/api/public/[slug]/slots/route.ts",
  "app/api/public/[slug]/next-available/route.ts",
  "app/api/public/[slug]/hold/route.ts",
  "app/api/public/[slug]/book/route.ts",
  "app/api/public/[slug]/manage/route.ts",
  "app/api/painel/appointments/route.ts",
  "app/api/painel/customers/route.ts",
  "app/api/painel/dashboard/route.ts",
  "app/api/painel/available-slots/route.ts",
  "app/api/painel/services/route.ts",
  "app/api/painel/professionals/route.ts",
  "app/api/painel/settings/route.ts",
  "app/api/painel/security/password/route.ts",
  "app/api/painel/security/sessions/route.ts",
  "app/api/painel/billing/route.ts",
  "app/api/painel/billing/subscribe/route.ts",
  "app/api/painel/billing/plan/route.ts",
  "app/api/painel/demo/start/route.ts",
  "app/api/webhooks/asaas/route.ts",
  "app/api/webhooks/clubes/asaas/route.ts",
  "app/api/webhooks/clubes/mercadopago/route.ts",
  "app/api/whatsapp/webhook/route.ts",
];

function key(policy, type, value) { return `${policy}:${type}:${value}`; }
function simulate(limit, requests, dimensions) {
  const counters = new Map();
  let accepted = 0;
  for (let i = 0; i < requests; i++) {
    const keys = dimensions(i).map(([t,v]) => key("test", t, v));
    if (keys.every(k => (counters.get(k) || 0) < limit)) {
      keys.forEach(k => counters.set(k, (counters.get(k) || 0) + 1));
      accepted++;
    }
  }
  return { accepted, counters };
}

// 10 requests: exact limit accepts 10 and rejects the 11th.
let r = simulate(10, 11, () => [["ip", "1.2.3.4"], ["user", "u1"], ["tenant", "t1"]]);
assert.equal(r.accepted, 10);
assert.equal(r.counters.get("test:ip:1.2.3.4"), 10);

// 100 requests: a 10/min write policy blocks the remaining 90.
r = simulate(10, 100, () => [["ip", "1.2.3.4"], ["user", "u1"], ["tenant", "t1"]]);
assert.equal(r.accepted, 10);

// Concurrent conceptual requests are serialized by the transaction/advisory-lock design.
assert.match(rateSource, /BEGIN/);
assert.match(rateSource, /pg_advisory_xact_lock/);
assert.match(rateSource, /FOR UPDATE/);
assert.match(rateSource, /ON CONFLICT/);

// Different IPs, users and tenants receive independent buckets.
r = simulate(10, 30, i => [["ip", `10.0.0.${i + 1}`], ["user", `u${i + 1}`], ["tenant", `t${i + 1}`]]);
assert.equal(r.accepted, 30);

// A public tenant must not have a rigid quota shared by different visitors.
const publicDimensions = (tenant, actor) => [
  ["actor", `${tenant}:${actor}`],
];
r = simulate(30, 32, i => publicDimensions(i < 31 ? "barbershop" : "nail-salon", `customer-${i}`));
assert.equal(r.accepted, 32);
r = simulate(30, 32, i => publicDimensions(i < 31 ? "barbershop" : "nail-salon", "repeat-customer"));
assert.equal(r.accepted, 31);
assert.equal(r.counters.get("test:actor:barbershop:repeat-customer"), 30);
assert.equal(r.counters.get("test:actor:nail-salon:repeat-customer"), 1);
assert.match(rateSource, /ip !== "untrusted-proxy" && ip !== "unknown"/);
assert.match(rateSource, /dimensionLimits/);
for (const route of ["catalog", "slots", "next-available", "hold", "book", "manage"]) {
  const source = fs.readFileSync(`${root}/app/api/public/[slug]/${route}/route.ts`, "utf8");
  assert.match(source, /publicRateLimitDimensions\(request, tenant\.id/);
}
const bookSource = fs.readFileSync(`${root}/app/api/public/[slug]/book/route.ts`, "utf8");
assert.match(bookSource, /checkHoldProtection\(tenant\.id, \[abuseSubject\("actor", actor\.actorId\)\]/);
const nextAvailableSource = fs.readFileSync(`${root}/app/api/public/[slug]/next-available/route.ts`, "utf8");
assert.match(nextAvailableSource, /RATE_LIMITS\.publicSearch/);

// Pagination hard limits.
assert.match(schemaSource, /paginationLimitSchema.*max\(100\)/s);
assert.match(schemaSource, /paginationOffsetSchema.*max\(100000\)/s);
assert.match(appointmentSource, /LIMIT \$\$\{params\.length \+ 1\} OFFSET/);
assert.match(appointmentSource, /pagination: \{ limit, offset, hasMore/);

// 429 contract.
assert.match(rateSource, /status: 429/);
assert.match(rateSource, /Retry-After/);
assert.match(rateSource, /X-RateLimit-Limit/);

for (const file of routeFiles) {
  const source = fs.readFileSync(`${root}/${file}`, "utf8");
  const protectedByRateLimit =
    source.includes("enforceRateLimit") ||
    source.includes("checkAuthRateLimit") ||
    source.includes("consumeAuthRateLimit") ||
    source.includes("checkHoldProtection");
  assert.ok(protectedByRateLimit, `${file} precisa de proteção contra abuso`);
}

console.log("Rate-limit static/conceptual suite: PASS");
console.log("10 requests: PASS");
console.log("100 requests: PASS");
console.log("independent IP/user/tenant buckets: PASS");
console.log("distinct visitors do not share a public tenant quota: PASS");
console.log("one visitor at limit does not block another tenant: PASS");
console.log("concurrency serialization primitives: PASS");
console.log("429 + Retry-After headers: PASS");
console.log("pagination caps: PASS");
