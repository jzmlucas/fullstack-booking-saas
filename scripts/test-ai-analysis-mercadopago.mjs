import assert from "node:assert/strict";
import { ANALYSIS_PRICE_CENTS, reconcileAnalysisPix } from "../lib/ai-analysis-mp.ts";

assert.equal(ANALYSIS_PRICE_CENTS, 1999);
const orderId = "11111111-1111-4111-8111-111111111111";
const originalFetch = globalThis.fetch;
const originalId = process.env.CLUB_MP_CLIENT_ID;
const originalSecret = process.env.CLUB_MP_CLIENT_SECRET;
process.env.CLUB_MP_CLIENT_ID = "test-client";
process.env.CLUB_MP_CLIENT_SECRET = "test-secret";
let paymentStatus = "approved";
let amount = 19.99;
let collector = 123;
let orderStatus = "pending";
let approvals = 0;
let refunds = 0;
globalThis.fetch = async (url, options) => {
  assert.equal(options.cache, "no-store");
  if (url.endsWith("/oauth/token")) return { ok: true, json: async () => ({ access_token: "test-token" }) };
  assert.equal(options.headers.Authorization, "Bearer test-token");
  if (url.endsWith("/users/me")) return { ok: true, json: async () => ({ id: 123 }) };
  if (url.endsWith("/v1/payments/456")) return { ok: true, json: async () => ({ id: 456, status: paymentStatus, collector_id: collector, transaction_amount: amount, external_reference: orderId }) };
  throw new Error(`Unexpected URL ${url}`);
};
const client = { query: async (sql) => {
  if (sql.includes("FROM ai_analysis_purchases")) return { rows: [{ id: orderId, amount_cents: 1999 }] };
  if (sql.includes("SET status='paid'")) { if (orderStatus === "pending") { approvals++; orderStatus = "paid"; } return { rowCount: 1 }; }
  if (sql.includes("SET status='refunded'")) { refunds++; orderStatus = "refunded"; return { rowCount: 1 }; }
  return { rows: [], rowCount: 0 };
}, release() {} };
const db = { connect: async () => client };
try {
  await reconcileAnalysisPix(db, "456");
  await reconcileAnalysisPix(db, "456");
  assert.equal(approvals, 1, "repeated approval must not create another credit");
  amount = 9.99;
  await reconcileAnalysisPix(db, "456");
  assert.equal(approvals, 1, "wrong amount must not approve");
  amount = 19.99;
  collector = 999;
  await reconcileAnalysisPix(db, "456");
  assert.equal(approvals, 1, "another collector must not approve");
  collector = 123;
  paymentStatus = "refunded";
  await reconcileAnalysisPix(db, "456");
  assert.equal(refunds, 1);
  await assert.rejects(reconcileAnalysisPix(db, "invalid"), /Pagamento inválido/);
} finally {
  globalThis.fetch = originalFetch;
  if (originalId === undefined) delete process.env.CLUB_MP_CLIENT_ID; else process.env.CLUB_MP_CLIENT_ID = originalId;
  if (originalSecret === undefined) delete process.env.CLUB_MP_CLIENT_SECRET; else process.env.CLUB_MP_CLIENT_SECRET = originalSecret;
}
console.log("Analysis Pix price, duplicate, amount, collector, refund: PASS");
