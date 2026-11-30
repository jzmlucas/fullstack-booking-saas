/** Integration tests: run only against a migrated, disposable database named *_test.
 * DATABASE_URL=.../folhaagenda_test npm run test:accounts
 * No external payment/email/WhatsApp requests are made.
 */
import assert from "node:assert/strict";
import { createHash, randomUUID, randomInt } from "node:crypto";
import { pathToFileURL } from "node:url";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";
import { pool } from "../lib/db";
import {
  createAuthSession,
  getSessionFromRequest,
  requireAuth,
} from "../lib/auth";
import { hashToken } from "../lib/security";
import { DELETE, GET, POST } from "../app/api/conta/estabelecimentos/route";
import { POST as changePassword } from "../app/api/painel/security/password/route";
import { POST as resetPassword } from "../app/api/auth/reset-password/route";
import { POST as login } from "../app/api/painel/auth/route";
import { verifyEmailToken } from "../lib/email-verification";
import { processAsaasWebhook } from "../lib/asaas";
import { claimAccountDocument } from "../lib/account-document";
export async function runAccountsTests() {
  if (!pool) throw new Error("DATABASE_URL obrigatório.");
  const suffix = randomUUID().slice(0, 8);
  const ids: string[] = [];
  const accountIds: string[] = [];
  const claimedDocs: string[] = [];
  function testCpf() {
    const digits = Array.from({ length: 9 }, () => randomInt(10));
    for (const length of [9, 10]) {
      const remainder = digits.reduce((sum, digit, index) => sum + digit * (length + 1 - index), 0) % 11;
      digits.push(remainder < 2 ? 0 : 11 - remainder);
    }
    return digits.join("");
  }
  const docs = [testCpf(), testCpf()];
  const password = "Account-test-42!";
  const hash = await bcrypt.hash(password, 12);
  function req(slug?: string, token?: string, body?: unknown, method?: string) {
    return new NextRequest("http://localhost/api/conta/estabelecimentos", {
      method: method || (body ? "POST" : "GET"),
      headers: {
        ...(token ? { cookie: `hdm_session=${token}` } : {}),
        ...(slug ? { "x-establishment-slug": slug } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  const pass = (name: string) => console.log("PASS accounts: " + name);
  try {
    for (let i = 0; i < 2; i++) {
      const {
        rows: [t],
      } = await pool.query(
        `INSERT INTO tenants(slug,name,billing_cpf_cnpj) VALUES($1,$2,$3) RETURNING id,slug,account_id`,
        [`acct-${suffix}-${i}`, `Test ${i}`, docs[i]],
      );
      ids.push(t.id);
      accountIds.push(t.account_id);
      claimedDocs.push(docs[i]);
      await pool.query(
        `INSERT INTO tenant_members(tenant_id,name,email,password_hash,role,email_verified) VALUES($1,'Test Owner',$2,$3,'owner',true)`,
        [t.id, `acct-${suffix}-${i}@example.test`, hash],
      );
    }
    const {
      rows: [member],
    } = await pool.query(
      `SELECT m.*,t.slug FROM tenant_members m JOIN tenants t ON t.id=m.tenant_id WHERE t.id=$1`,
      [ids[0]],
    );
    const user = {
      id: member.id,
      userId: member.user_id,
      tenantId: ids[0],
      name: member.name,
      email: member.email,
      role: "owner" as const,
      tenantSlug: member.slug,
      tenantName: "Test",
    };
    let token = await createAuthSession(user, req());
    const { rows: [secondMember] } = await pool.query(
      `SELECT m.*,t.slug FROM tenant_members m JOIN tenants t ON t.id=m.tenant_id WHERE t.id=$1`,
      [ids[1]],
    );
    const secondUser = {
      id: secondMember.id,
      userId: secondMember.user_id,
      tenantId: ids[1],
      name: secondMember.name,
      email: secondMember.email,
      role: "owner" as const,
      tenantSlug: secondMember.slug,
      tenantName: "Test",
    };
    const secondToken = await createAuthSession(secondUser, req());
    const lastUnitRemoval = await DELETE(req(undefined, secondToken, { tenantId: ids[1] }, "DELETE"));
    assert.equal(lastUnitRemoval.status, 409);
    assert.equal((await pool.query(`SELECT 1 FROM tenants WHERE id=$1`, [ids[1]])).rowCount, 1);
    pass("removal refuses to delete the account's last establishment");
    assert.equal((await GET(req(undefined, token)))!.status, 200);
    pass("hub available independently of billing");
    assert.equal(
      await getSessionFromRequest(req(`acct-${suffix}-1`, token)),
      null,
    );
    pass("forged unit context cannot access another account");
    const missing = await requireAuth(req(undefined, token));
    assert("errorResponse" in missing);
    assert.equal(missing.errorResponse.status, 400);
    pass("resource APIs require explicit establishment context");
    assert.equal(
      (await getSessionFromRequest(req(member.slug, token)))?.tenantId,
      ids[0],
    );
    pass("first unit retains original IDs and authorized context");
    // Burst of independent transaction clients, tests the row lock on native PostgreSQL.
    const attempts = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        POST(
          req(undefined, token, {
            name: `Unit ${i}`,
            slug: `unit-${suffix}-${i}`,
            plan: "essencial",
          }),
        ),
      ),
    );
    assert.equal(attempts.filter((r) => r?.status === 201).length, 2);
    assert.equal(attempts.filter((r) => r?.status === 409).length, 6);
    pass("concurrent creation permits only three units");
    // The eight concurrent create calls intentionally exercise one account's
    // write limit. Reset only that synthetic user's counter before unrelated
    // removal assertions so the rate limiter does not mask their HTTP result.
    const panelSensitiveUserKey = createHash("sha256")
      .update(`api:panel-sensitive:user:${member.user_id}`, "utf8")
      .digest("hex");
    await pool.query(`DELETE FROM api_rate_limits WHERE key_hash=$1`, [
      panelSensitiveUserKey,
    ]);
    const { rows: units } = await pool.query(
      `SELECT t.* FROM tenants t WHERE account_id=(SELECT account_id FROM tenants WHERE id=$1) ORDER BY created_at,id`,
      [ids[0]],
    );
    assert.equal(units.length, 3);
    const extra = units.find((t) => t.id !== ids[0]);
    assert.equal(extra.subscription_status, "suspended");
    assert(new Date(extra.trial_ends_at) <= new Date());
    assert.equal(extra.billing_cpf_cnpj, docs[0]);
    pass(
      "additional establishments inherit document, receive no trial, and require payment",
    );
    const allowed = await requireAuth(req(member.slug, token));
    assert("user" in allowed);
    const blocked = await requireAuth(req(extra.slug, token));
    assert("errorResponse" in blocked);
    assert.equal(blocked.errorResponse.status, 402);
    const billing = await requireAuth(req(extra.slug, token), ["owner"], {
      allowBilling: true,
    });
    assert("user" in billing);
    pass("unpaid unit does not block first unit; billing remains available");
    const {
      rows: [acct],
    } = await pool.query(`SELECT * FROM accounts WHERE id=$1`, [
      units[0].account_id,
    ]);
    assert.equal(acct.trial_tenant_id, ids[0]);
    await assert.rejects(
      pool.query(
        `INSERT INTO tenants(slug,name,billing_cpf_cnpj) VALUES($1,'Duplicate',$2)`,
        [`duplicate-${suffix}`, docs[0]],
      ),
    );
    pass("duplicate document cannot create another account or trial");
    await assert.rejects(
      claimAccountDocument(acct.id, member.user_id, docs[1]),
    );
    pass("account document cannot be replaced");
    await pool.query(
      `UPDATE tenants SET subscription_status='active',paid_until=now()+interval '30 days' WHERE id=$1`,
      [extra.id],
    );
    const activeBillingRemoval = await DELETE(req(undefined, token, { tenantId: extra.id }, "DELETE"));
    assert.equal(activeBillingRemoval.status, 409);
    assert.equal((await pool.query(`SELECT 1 FROM tenants WHERE id=$1`, [extra.id])).rowCount, 1);
    pass("removal blocks an establishment with active billing");
    await pool.query(
      `UPDATE tenants SET subscription_status='suspended',asaas_subscription_id=$2 WHERE id=$1`,
      [extra.id, `sub-suspended-${suffix}`],
    );
    const suspendedBillingRemoval = await DELETE(req(undefined, token, { tenantId: extra.id }, "DELETE"));
    assert.equal(suspendedBillingRemoval.status, 409);
    await pool.query(
      `UPDATE tenants SET subscription_status='active',asaas_subscription_id=NULL WHERE id=$1`,
      [extra.id],
    );
    pass("removal blocks suspended units while provider billing remains open");
    assert("user" in (await requireAuth(req(extra.slug, token))));
    pass("independent paid unit unlocks with its own billing status");
    await pool.query(
      `UPDATE tenants SET asaas_customer_id=$2,asaas_subscription_id=$3 WHERE id=$1`,
      [ids[0], `shared-${suffix}`, `sub-first-${suffix}`],
    );
    await pool.query(
      `UPDATE tenants SET asaas_customer_id=$2,asaas_subscription_id=$3 WHERE id=$1`,
      [extra.id, `shared-${suffix}`, `sub-extra-${suffix}`],
    );
    await processAsaasWebhook(`evt-isolation-${suffix}`, {
      event: "PAYMENT_OVERDUE",
      payment: {
        id: `pay-${suffix}`,
        subscription: `sub-extra-${suffix}`,
        customer: `shared-${suffix}`,
        value: 29,
        status: "OVERDUE",
        billingType: "BOLETO",
      },
    });
    const { rows: states } = await pool.query(
      `SELECT id,subscription_status FROM tenants WHERE id=ANY($1::uuid[])`,
      [[ids[0], extra.id]],
    );
    assert.equal(
      states.find((t) => t.id === ids[0]).subscription_status,
      "trialing",
    );
    assert.equal(
      states.find((t) => t.id === extra.id).subscription_status,
      "past_due",
    );
    pass(
      "webhook resolves exact subscription even when two units share an Asaas customer",
    );
    const removable = units.find((t) => t.id !== ids[0] && t.id !== extra.id);
    assert(removable, "expected a third establishment fixture");
    await pool.query(
      `INSERT INTO club_plans(tenant_id,name,slug,price_cents,cycle_months,status)
       VALUES($1,'Histórico de teste',$2,1000,1,'draft')`,
      [removable.id, `history-${suffix}`],
    );
    const { rows: [clubPlan] } = await pool.query(
      `SELECT id FROM club_plans WHERE tenant_id=$1 AND slug=$2`,
      [removable.id, `history-${suffix}`],
    );
    const { rows: [planVersion] } = await pool.query(
      `INSERT INTO club_plan_versions(tenant_id,plan_id,version,terms)
       VALUES($1,$2,1,'{"test":true}'::jsonb) RETURNING id`,
      [removable.id, clubPlan.id],
    );
    const { rows: [customer] } = await pool.query(
      `INSERT INTO customers(tenant_id,name,phone) VALUES($1,'Cliente de teste',$2) RETURNING id`,
      [removable.id, `119${suffix}0000`],
    );
    const { rows: [clubSubscription] } = await pool.query(
      `INSERT INTO club_subscriptions(tenant_id,plan_id,plan_version_id,customer_id,status)
       VALUES($1,$2,$3,$4,'pending') RETURNING id`,
      [removable.id, clubPlan.id, planVersion.id, customer.id],
    );
    const pendingClubRemoval = await DELETE(req(undefined, token, { tenantId: removable.id }, "DELETE"));
    assert.equal(pendingClubRemoval.status, 409);
    pass("removal blocks a pending club subscription");
    await pool.query(`UPDATE club_subscriptions SET status='canceled' WHERE id=$1`, [clubSubscription.id]);
    const removal = await DELETE(req(undefined, token, { tenantId: removable.id }, "DELETE"));
    assert.equal(removal.status, 200);
    assert.equal((await pool.query(`SELECT 1 FROM tenants WHERE id=$1`, [removable.id])).rowCount, 0);
    assert.equal((await pool.query(`SELECT 1 FROM club_plans WHERE tenant_id=$1`, [removable.id])).rowCount, 0);
    assert.equal((await pool.query(`SELECT 1 FROM tenant_members WHERE tenant_id=$1`, [removable.id])).rowCount, 0);
    assert.equal((await pool.query(`SELECT 1 FROM customers WHERE tenant_id=$1`, [removable.id])).rowCount, 0);
    pass("eligible removal deletes the establishment and its club/member history");
    await assert.rejects(
      pool.query(
        `UPDATE tenants SET subscription_status='trialing',trial_ends_at=now()+interval '14 days' WHERE id=$1`,
        [extra.id],
      ),
    );
    pass("database rejects a new trial for an additional establishment");
    await pool.query(
      `UPDATE tenant_members SET is_active=false WHERE tenant_id=$1 AND user_id=$2`,
      [extra.id, member.user_id],
    );
    assert.equal(await getSessionFromRequest(req(extra.slug, token)), null);
    pass("revoked membership immediately loses access");
    await pool.query(
      `UPDATE tenant_members SET is_active=true WHERE tenant_id=$1 AND user_id=$2`,
      [extra.id, member.user_id],
    );
    const changed = await changePassword(req(member.slug, token, { currentPassword: password, newPassword: "Temp-account-test-44!" }));
    assert.equal(changed.status, 200);
    assert.equal(await getSessionFromRequest(req(member.slug, token)), null);
    token = changed.headers.get("set-cookie")!.match(/hdm_session=([^;]+)/)![1];
    assert((await getSessionFromRequest(req(member.slug, token)))?.userId === member.user_id);
    pass("password change atomically revokes global sessions and issues a fresh session");
    const resetToken = "reset-" + randomUUID() + randomUUID();
    await pool.query(
      `INSERT INTO password_reset_tokens(member_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')`,
      [member.user_id, hashToken(resetToken)],
    );
    const reset = await resetPassword(
      req(undefined, undefined, {
        token: resetToken,
        password: "New-account-test-43!",
      }),
    );
    assert.equal(reset.status, 200);
    assert.equal(await getSessionFromRequest(req(member.slug, token)), null);
    pass("password recovery revokes all global sessions atomically");
    const oldLogin = await login(
      req(undefined, undefined, { email: member.email, password }),
    );
    assert.equal(oldLogin.status, 401);
    const newLogin = await login(
      req(undefined, undefined, {
        email: member.email,
        password: "New-account-test-43!",
      }),
    );
    assert.equal(newLogin.status, 200);
    pass("one global password logs into all memberships");
    await pool.query(
      `UPDATE account_users SET email_verified=false WHERE id=$1`,
      [member.user_id],
    );
    const verifyToken = "verify-" + randomUUID() + randomUUID();
    await pool.query(
      `INSERT INTO email_verification_tokens(member_id,token_hash,expires_at) VALUES($1,$2,now()+interval '1 hour')`,
      [member.user_id, hashToken(verifyToken)],
    );
    assert((await verifyEmailToken(verifyToken)).ok);
    assert(!(await verifyEmailToken(verifyToken)).ok);
    pass("email verification updates global identity and token is single-use");
    const retainedToken = await createAuthSession(user, req());
    await pool.query(`DELETE FROM tenants WHERE account_id=$1`, [acct.id]);
    assert.equal((await GET(req(undefined, retainedToken)))!.status, 200);
    pass(
      "global account session survives deletion of its anchor establishment",
    );
    const emptyLogin = await login(
      req(undefined, undefined, {
        email: member.email,
        password: "New-account-test-43!",
      }),
    );
    assert.equal(emptyLogin.status, 200);
    pass("account without establishments can still log in");
    await pool.query(`DELETE FROM accounts WHERE id=$1`, [acct.id]);
    await assert.rejects(
      pool.query(
        `INSERT INTO tenants(slug,name,billing_cpf_cnpj) VALUES($1,'Recycled',$2)`,
        [`recycle-${suffix}`, docs[0]],
      ),
    );
    pass("document claims survive deletion and prevent trial recycling");
  } finally {
    // Test fixtures only. Durable claims are deliberately cleaned from this disposable DB.
    const { rows: accts } = await pool.query(
      `SELECT id,owner_user_id FROM accounts WHERE id=ANY($1::uuid[])`,
      [accountIds],
    );
    for (const a of accts) {
      await pool.query(`DELETE FROM tenants WHERE account_id=$1`, [a.id]);
      await pool.query(`DELETE FROM accounts WHERE id=$1`, [a.id]);
    }
    await pool.query(`DELETE FROM account_users WHERE email LIKE $1`, [
      `acct-${suffix}-%@example.test`,
    ]);
    await pool.query(
      `DELETE FROM account_document_claims WHERE document=ANY($1::text[])`,
      [claimedDocs],
    );
    await pool.query(`DELETE FROM billing_events WHERE id=$1`, [`evt-isolation-${suffix}`]);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = new URL(process.env.DATABASE_URL || "postgres://localhost/none");
  if (!url.pathname.endsWith("_test"))
    throw new Error(
      "Use somente banco descartável com nome terminado em _test.",
    );
  runAccountsTests()
    .then(() => pool?.end())
    .catch(async (e) => {
      console.error(e);
      await pool?.end();
      process.exitCode = 1;
    });
}
