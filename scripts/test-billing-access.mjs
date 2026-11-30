import assert from "node:assert/strict";
import { getAccessState } from "../lib/billing-access.ts";

const now = new Date("2026-10-08T12:00:00Z");

let access = getAccessState({
  subscription_status: "trialing",
  trial_ends_at: "2026-10-10T12:00:00Z",
}, now);
assert.equal(access.state, "trialing");
assert.equal(access.allowed, true);
assert.equal(access.daysRemaining, 2);

access = getAccessState({
  subscription_status: "trialing",
  trial_ends_at: "2026-10-08T23:59:59Z",
}, now);
assert.equal(access.state, "trialing");
assert.equal(access.daysRemaining, 0);

access = getAccessState({
  subscription_status: "trialing",
  trial_ends_at: "2026-10-01T12:00:00Z",
}, now);
assert.equal(access.allowed, false);
assert.equal(access.state, "canceled");

access = getAccessState({
  subscription_status: "active",
  asaas_subscription_id: "sub_1",
  paid_until: "2026-10-20T00:00:00Z",
}, now);
assert.equal(access.state, "active");
assert.equal(access.allowed, true);

access = getAccessState({
  subscription_status: "past_due",
  asaas_subscription_id: "sub_1",
  past_due_since: "2026-10-05T12:00:00Z",
}, now);
assert.equal(access.state, "past_due");
assert.equal(access.allowed, true);
assert.equal(access.daysRemaining, 4);

access = getAccessState({
  subscription_status: "past_due",
  asaas_subscription_id: "sub_1",
  past_due_since: "2026-09-30T12:00:00Z",
}, now);
assert.equal(access.state, "suspended");
assert.equal(access.allowed, false);

access = getAccessState({
  subscription_status: "canceled",
  paid_until: "2026-10-20T00:00:00Z",
}, now);
assert.equal(access.state, "active");
assert.equal(access.allowed, true);

console.log("PASS: billing access state");
