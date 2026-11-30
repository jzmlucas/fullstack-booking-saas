import assert from "node:assert/strict";
import { NextRequest } from "next/server";

process.env.SESSION_SECRET = "local-rate-limit-test-secret-with-32-bytes";

const { proxy } = await import("../proxy.ts");
const { BOOKING_ACTOR_COOKIE, clientIpFromHeaders } = await import("../lib/security.ts");
const { publicRateLimitDimensions, RATE_LIMITS } = await import("../lib/rate-limit.ts");

function visitor(ip = null) {
  const headers = new Headers({ accept: "application/json" });
  if (ip) headers.set("x-forwarded-for", ip);
  const request = new NextRequest("https://folhaagenda.com.br/api/public/salao/slots", { headers });
  const response = proxy(request);
  const cookie = response.cookies.get(BOOKING_ACTOR_COOKIE)?.value;
  assert.ok(cookie, "o proxy deve entregar um ator assinado na primeira API pública");
  assert.equal(request.cookies.get(BOOKING_ACTOR_COOKIE)?.value, cookie,
    "o handler deve receber o mesmo ator da resposta");
  assert.match(response.headers.get("x-middleware-request-cookie") || "", /hdm_booking_actor=/,
    "o proxy deve encaminhar o cookie ao handler do Next.js");
  return request;
}

function simulate(policy, requests) {
  const counts = new Map();
  let accepted = 0;
  for (const dimensions of requests) {
    if (dimensions.some((dimension) =>
      (counts.get(`${dimension.type}:${dimension.value}`) || 0) >=
      (policy.dimensionLimits?.[dimension.type] ?? policy.limit))) continue;
    for (const dimension of dimensions) {
      const key = `${dimension.type}:${dimension.value}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    accepted++;
  }
  return accepted;
}

process.env.TRUST_PROXY_HEADERS = "false";
const visitors = Array.from({ length: 100 }, () => visitor());
const isolated = visitors.map((request) => publicRateLimitDimensions(request, "tenant-a"));
assert.ok(isolated.every((dimensions) => dimensions.length === 1 && dimensions[0].type === "actor"),
  "sem IP confiável, não deve existir contador coletivo de tenant ou proxy");
assert.equal(new Set(isolated.map((dimensions) => dimensions[0].value)).size, 100);
assert.equal(simulate(RATE_LIMITS.publicRead, isolated), 100,
  "cem visitantes distintos devem poder consultar a agenda no mesmo minuto");
assert.equal(simulate(RATE_LIMITS.publicRead,
  Array.from({ length: 61 }, () => publicRateLimitDimensions(visitors[0], "tenant-a"))), 60,
  "um ator repetitivo deve ser limitado");

process.env.TRUST_PROXY_HEADERS = "true";
assert.equal(clientIpFromHeaders(new Headers({ "x-forwarded-for": "203.0.113.10, 10.0.0.2" })), "203.0.113.10");
assert.equal(clientIpFromHeaders(new Headers({ "x-forwarded-for": "not-an-ip" })), "unknown",
  "um proxy mal configurado não deve criar chaves arbitrárias de IP");
const sharedIpVisitors = Array.from({ length: 100 }, () => visitor("203.0.113.10"));
const sharedIp = sharedIpVisitors.map((request) => publicRateLimitDimensions(request, "tenant-a"));
assert.ok(sharedIp.every((dimensions) => dimensions.some((dimension) => dimension.type === "ip")));
assert.equal(simulate(RATE_LIMITS.publicRead, sharedIp), 100,
  "visitantes distintos no mesmo IP não devem atingir o teto individual de 60");
assert.equal(simulate(RATE_LIMITS.publicRead,
  Array.from({ length: 601 }, (_, index) =>
    publicRateLimitDimensions(sharedIpVisitors[index % sharedIpVisitors.length], "tenant-a"))), 600,
  "o IP confiável continua limitado contra rotação de cookies");

const sameVisitorOtherTenant = publicRateLimitDimensions(sharedIpVisitors[0], "tenant-b");
assert.notEqual(sharedIp[0][0].value, sameVisitorOtherTenant[0].value,
  "a cota do ator deve ser isolada por estabelecimento");

console.log("Public rate limits: peak, repeat actor, shared trusted IP and tenant isolation PASS");
