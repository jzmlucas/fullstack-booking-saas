// Teste de integração do fluxo de planos e cobrança: usa as rotas reais, um PostgreSQL migrado
// e um Asaas simulado localmente. NÃO toca no Asaas de verdade.
//
//   DATABASE_URL=postgresql://... npm run test:billing-flow
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";

if (!process.env.DATABASE_URL) {
  console.log("SKIP: defina DATABASE_URL (banco de teste já migrado) para rodar o fluxo de cobrança.");
  process.exit(0);
}

// ---- Asaas simulated entirely in process -------------------------------
const calls = [];
let paymentSeq = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.origin !== "http://127.0.0.1:59999") throw new Error("External requests forbidden in billing test");
  const path = url.pathname + url.search;
  const method = init.method || "GET";
  const body = init.body ? JSON.parse(init.body) : undefined;
  calls.push({ method, path, body });
  const json = (data, status=200) => new Response(JSON.stringify(data), { status, headers: {"Content-Type":"application/json"} });
  if (method === "GET" && path.startsWith("/customers?")) return json({ data: [] });
  if (method === "POST" && path === "/customers") return json({ id: "cus_test" });
  if (method === "POST" && path === "/subscriptions") return json({ id: "sub_test", status: "ACTIVE" });
  if (method === "POST" && path === "/checkouts") return json({ id: "checkout_test", link: "http://127.0.0.1:59999/checkout/checkout_test", status: "ACTIVE" });
  if (method === "PUT" && path.startsWith("/subscriptions/")) return json({ id: "sub_test" });
  if (method === "GET" && path.includes("/payments")) return json({ data: [{ invoiceUrl: "https://asaas.test/fatura/1" }] });
  if (method === "POST" && path === "/payments") return json({ id: `pay_up_${++paymentSeq}`, invoiceUrl: `https://asaas.test/up/${paymentSeq}` });
  if (method === "DELETE" && path.startsWith("/payments/")) return json({ deleted: true });
  return json({errors:[{description:"Unmocked endpoint"}]},404);
};
process.env.ASAAS_BASE_URL = "http://127.0.0.1:59999";
process.env.ASAAS_API_KEY = "test_key_not_real";
process.env.ASAAS_TEST_MODE = "true";
process.env.SESSION_SECRET ||= randomBytes(32).toString("hex");

const { NextRequest } = await import("next/server");
const { pool } = await import("../lib/db");
const { processAsaasWebhook } = await import("../lib/asaas");
const { runBillingMaintenance } = await import("../lib/billing");
const billingRoute = await import("../app/api/painel/billing/route");
const planRoute = await import("../app/api/painel/billing/plan/route");
const subscribeRoute = await import("../app/api/painel/billing/subscribe/route");

if (!new URL(process.env.DATABASE_URL).pathname.endsWith("_test")) throw new Error("Use a disposable database ending in _test");
// ---- Fixtures -------------------------------------------------------------
const suffix = randomBytes(4).toString("hex");
const { rows: [tenant] } = await pool.query(
  `INSERT INTO tenants (slug, name, timezone, plan, subscription_status, slot_step_minutes, min_lead_hours, max_lead_days, billing_cpf_cnpj, billing_cycle_preference)
   VALUES ($1,'Teste Cobrança','America/Sao_Paulo','essencial','trialing',30,2,60,'52998224725','monthly') RETURNING id, slug, account_id, trial_ends_at`,
  [`teste-cobranca-${suffix}`]
);
const tenantId = tenant.id;
await pool.query("UPDATE tenants SET billing_cycle='annual' WHERE id=$1", [tenantId]);
assert.equal((await pool.query("SELECT billing_cycle FROM tenants WHERE id=$1", [tenantId])).rows[0].billing_cycle, "annual");
await pool.query("UPDATE tenants SET billing_cycle='monthly' WHERE id=$1", [tenantId]);
await assert.rejects(
  pool.query("UPDATE tenants SET billing_cycle='MONTHLY' WHERE id=$1", [tenantId]),
  (error) => error.code === "23514",
);
const { rows: [member] } = await pool.query(
  `INSERT INTO tenant_members (tenant_id,name,email,password_hash,role,is_active,email_verified,email_verified_at)
   VALUES ($1,'Dona','dona-${suffix}@teste.local','$2b$12$' || repeat('a',53),'owner',true,true,NOW()) RETURNING id`,
  [tenantId]
);
const token = randomBytes(48).toString("base64url");
await pool.query(
  `INSERT INTO auth_sessions (member_id,tenant_id,token_hash,expires_at) VALUES ($1,$2,$3,NOW() + INTERVAL '1 day')`,
  [member.id, tenantId, createHash("sha256").update(token).digest("hex")]
);
const startCycle = new Date();
await pool.query(
  `UPDATE tenants SET subscription_started_at=$2, cycle_started_at=$2, cycle_ends_at=$2::timestamptz + INTERVAL '1 month' WHERE id=$1`,
  [tenantId, startCycle.toISOString()]
);
await pool.query(
  `INSERT INTO whatsapp_message_cycles(tenant_id,plan_code,cycle_started_at,cycle_ends_at,used_messages,limit_messages)
   VALUES ($1,'essencial',$2,$2::timestamptz + INTERVAL '1 month',250,300)`,
  [tenantId, startCycle.toISOString()]
);
async function addProfessional(name, active = true) {
  await pool.query(`INSERT INTO professionals (tenant_id,name,is_active) VALUES ($1,$2,$3)`, [tenantId, name, active]);
}
await addProfessional("Prof 1");

const clearRate = () => pool.query(`DELETE FROM api_rate_limits`);
function req(method, url, body) {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "x-establishment-slug": tenant.slug, "content-type": "application/json", cookie: `hdm_session=${token}`, origin: "http://localhost", host: "localhost" },
    body: body ? JSON.stringify(body) : undefined,
  });
}
async function call(handler, method, url, body) {
  await clearRate();
  const res = await handler(req(method, url, body));
  return { status: res.status, data: await res.json() };
}
const getTenant = async () => (await pool.query(`SELECT * FROM tenants WHERE id=$1`, [tenantId])).rows[0];
const latestCycle = async () => (await pool.query(`SELECT * FROM whatsapp_message_cycles WHERE tenant_id=$1 ORDER BY cycle_started_at DESC LIMIT 1`, [tenantId])).rows[0];
let evt = 0;
const webhook = (event, extra = {}) => processAsaasWebhook(`evt_${suffix}_${++evt}`, { event, ...extra });
const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const ok = (msg) => console.log(`PASS: ${msg}`);

try {
  // 1. Teste grátis: trocar de plano é imediato e gratuito, e o consumo é preservado.
  let r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "profissional" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.mode, "immediate");
  assert.equal((await getTenant()).plan, "profissional");
  let c = await latestCycle();
  assert.equal(c.limit_messages, 1250);
  assert.equal(c.used_messages, 250);
  assert.equal(calls.length, 0);
  ok("no teste grátis o upgrade é imediato, sem cobrança, e o consumo de WhatsApp é preservado");

  // 2. Downgrade durante o teste é bloqueado se há profissionais demais.
  await addProfessional("Prof 2");
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "essencial" });
  assert.equal(r.status, 409);
  assert.match(r.data.error, /Desative 1/);
  assert.equal((await getTenant()).plan, "profissional");
  ok("downgrade é bloqueado enquanto houver mais profissionais ativos que o plano comporta");
  await pool.query(`UPDATE professionals SET is_active=false WHERE tenant_id=$1 AND name='Prof 2'`, [tenantId]);

  // 3. Mesmo plano e plano inválido.
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "profissional" });
  assert.equal(r.status, 400);
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "basico" });
  assert.equal(r.status, 400);
  ok("plano igual ao atual e códigos antigos são recusados");

  // 4. Assinar: primeira cobrança só no fim do teste; status continua em teste.
  r = await call(subscribeRoute.POST, "POST", "/api/painel/billing/subscribe", { billingType: "BOLETO", plan: "profissional" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const subCall = calls.find((x) => x.path === "/subscriptions" && x.method === "POST");
  assert.equal(subCall.body.value, 69);
  assert.equal(subCall.body.nextDueDate, new Date(tenant.trial_ends_at).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }));
  let t = await getTenant();
  assert.equal(t.subscription_status, "trialing");
  assert.equal(t.asaas_subscription_id, "sub_test");
  assert.equal(r.data.invoiceUrl, "https://asaas.test/fatura/1");
  ok("assinatura vence no fim do teste e a conta continua em teste até o primeiro pagamento");

  // 5. SUBSCRIPTION_CREATED não ativa a conta.
  await webhook("SUBSCRIPTION_CREATED", { subscription: { id: "sub_test", customer: "cus_test", status: "ACTIVE", value: 69 } });
  assert.equal((await getTenant()).subscription_status, "trialing");
  ok("criar a assinatura não ativa a conta; só pagamento confirmado ativa");

  // 6. Troca durante o teste com assinatura criada atualiza o valor no Asaas.
  calls.length = 0;
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "equipe" });
  assert.equal(r.data.mode, "immediate");
  assert.deepEqual(calls.map((x) => `${x.method} ${x.path}`), ["PUT /subscriptions/sub_test"]);
  assert.equal(calls[0].body.value, 139);
  await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "profissional" });
  ok("trocar de plano antes da primeira cobrança ajusta o valor da assinatura");

  // 7. Primeiro pagamento: ativa, define período e reancora o ciclo de WhatsApp.
  const payment = { id: "pay_sub_1", subscription: "sub_test", customer: "cus_test", value: 69, status: "CONFIRMED", dueDate: today, billingType: "BOLETO" };
  await webhook("PAYMENT_CONFIRMED", { payment });
  t = await getTenant();
  assert.equal(t.subscription_status, "active");
  assert.ok(t.current_period_end && new Date(t.current_period_end) > new Date());
  const firstEnd = new Date(t.current_period_end).getTime();
  assert.equal(new Date(t.cycle_ends_at).getTime(), firstEnd);
  assert.equal(t.billing_type, "BOLETO");
  await webhook("PAYMENT_RECEIVED", { payment: { ...payment, status: "RECEIVED" } }); // evento diferente, mesmo pagamento
  assert.equal(new Date((await getTenant()).current_period_end).getTime(), firstEnd);
  const sameId = await processAsaasWebhook(`evt_${suffix}_${evt}`, { event: "PAYMENT_RECEIVED", payment });
  assert.match(sameId.message, /já processado/);
  ok("pagamento ativa a conta, define o período e não avança duas vezes com eventos repetidos");

  // 8. Pagamento adiantado do mês seguinte não renova a cota antes da hora.
  const nextDue = new Date(firstEnd).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  await webhook("PAYMENT_CONFIRMED", { payment: { ...payment, id: "pay_sub_2", dueDate: nextDue } });
  t = await getTenant();
  assert.equal(new Date(t.current_period_end).getTime(), firstEnd);
  assert.ok(new Date(t.paid_until).getTime() > firstEnd);
  ok("mensalidade paga adiantada fica registrada sem antecipar o ciclo de WhatsApp");

  // 9. Upgrade em conta paga gera cobrança proporcional e só vale depois de paga.
  calls.length = 0;
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "equipe" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.mode, "checkout");
  const payCall = calls.find((x) => x.method === "POST" && x.path === "/payments");
  // Período recém iniciado: diferença próxima de R$ 70 (139 - 69), nunca maior.
  assert.ok(payCall.body.value > 60 && payCall.body.value <= 70, `valor proporcional ${payCall.body.value}`);
  assert.equal(payCall.body.customer, "cus_test");
  t = await getTenant();
  assert.equal(t.plan, "profissional");
  assert.equal(t.pending_plan, "equipe");
  assert.equal(t.pending_plan_kind, "upgrade");
  const upgradePaymentId = t.pending_plan_payment_id;
  ok("upgrade em conta paga gera cobrança proporcional e mantém o plano até o pagamento");

  // 10. Pedir outro upgrade troca a cobrança pendente (e apaga a anterior).
  calls.length = 0;
  await pool.query(`UPDATE tenants SET plan='essencial' WHERE id=$1`, [tenantId]);
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "profissional" });
  assert.equal(r.data.mode, "checkout");
  assert.ok(calls.some((x) => x.method === "DELETE" && x.path === `/payments/${upgradePaymentId}`));
  t = await getTenant();
  assert.equal(t.pending_plan, "profissional");
  await pool.query(`UPDATE tenants SET plan='profissional' WHERE id=$1`, [tenantId]);
  // volta para o upgrade para equipe
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "equipe" });
  const pendingId = (await getTenant()).pending_plan_payment_id;
  ok("novo pedido de upgrade substitui a cobrança pendente anterior");

  // 11. Pagamento do upgrade libera o plano na hora e novo limite de WhatsApp, sem mexer no período.
  calls.length = 0;
  const periodBefore = (await getTenant()).current_period_end;
  await webhook("PAYMENT_RECEIVED", { payment: { id: pendingId, customer: "cus_test", value: 70, status: "RECEIVED", billingType: "BOLETO" } });
  t = await getTenant();
  assert.equal(t.plan, "equipe");
  assert.equal(t.pending_plan, null);
  assert.equal(t.subscription_status, "active");
  assert.equal(new Date(t.current_period_end).getTime(), new Date(periodBefore).getTime());
  assert.equal((await latestCycle()).limit_messages, 3750);
  const put = calls.find((x) => x.method === "PUT" && x.path === "/subscriptions/sub_test");
  assert.equal(put.body.value, 139);
  assert.equal(put.body.updatePendingPayments, true);
  ok("pagamento do upgrade libera o plano e a cota de WhatsApp na hora e passa a mensalidade para o novo valor");

  // 12. Downgrade em conta paga: agendado para o fim do período.
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "profissional" }); // downgrade agendado
  assert.equal(r.data.mode, "scheduled");
  t = await getTenant();
  assert.equal(t.pending_plan_kind, "downgrade");
  assert.equal(new Date(t.pending_plan_effective_at).getTime(), new Date(t.current_period_end).getTime());
  assert.equal(t.plan, "equipe");
  assert.equal(calls.filter((x) => x.method === "PUT").pop().body.value, 69);
  ok("downgrade em conta paga fica agendado para o fim do período e já reduz a próxima mensalidade");

  // 13. Antes da data, nada muda; WhatsApp continua com a cota do plano maior.
  await runBillingMaintenance(tenantId);
  assert.equal((await getTenant()).plan, "equipe");
  assert.equal((await latestCycle()).limit_messages, 3750);
  ok("até o fim do período pago o plano e a cota continuam os do plano maior");

  // 14. Desistir do downgrade devolve o valor da assinatura.
  calls.length = 0;
  r = await call(planRoute.DELETE, "DELETE", "/api/painel/billing/plan");
  assert.equal(r.status, 200);
  assert.equal(calls[0].body.value, 139);
  assert.equal((await getTenant()).pending_plan, null);
  r = await call(planRoute.DELETE, "DELETE", "/api/painel/billing/plan");
  assert.equal(r.status, 404);
  ok("cancelar o downgrade agendado restaura o valor da assinatura");

  // 15. Chegou o fim do período: o downgrade é aplicado (se couber nos profissionais).
  await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "essencial" });
  await pool.query(`UPDATE tenants SET pending_plan_effective_at = NOW() - INTERVAL '1 minute' WHERE id=$1`, [tenantId]);
  await addProfessional("Prof 3");
  await runBillingMaintenance(tenantId);
  t = await getTenant();
  assert.equal(t.plan, "equipe");
  assert.equal(t.pending_plan, null);
  ok("no fim do período, downgrade é descartado se ainda houver profissionais demais");

  await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "profissional" });
  await pool.query(`UPDATE tenants SET pending_plan_effective_at = NOW() - INTERVAL '1 minute' WHERE id=$1`, [tenantId]);
  const out = await runBillingMaintenance(tenantId);
  assert.equal(out.downgraded, 1);
  t = await getTenant();
  assert.equal(t.plan, "profissional");
  assert.equal((await latestCycle()).limit_messages, 1250);
  ok("no fim do período, o downgrade vale e a cota de WhatsApp passa a ser a do plano menor");

  // 16. Atraso: tolerância de 7 dias, depois suspensão; pagamento reativa.
  await webhook("PAYMENT_OVERDUE", { payment: { ...payment, id: "pay_sub_3", status: "OVERDUE" } });
  t = await getTenant();
  assert.equal(t.subscription_status, "past_due");
  assert.ok(t.past_due_since);
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "equipe" });
  assert.equal(r.status, 409);
  await runBillingMaintenance(tenantId);
  assert.equal((await getTenant()).subscription_status, "past_due");
  await pool.query(`UPDATE tenants SET past_due_since = NOW() - INTERVAL '8 days' WHERE id=$1`, [tenantId]);
  await runBillingMaintenance(tenantId);
  assert.equal((await getTenant()).subscription_status, "suspended");
  await webhook("PAYMENT_RECEIVED", { payment: { ...payment, id: "pay_sub_3", status: "RECEIVED" } });
  t = await getTenant();
  assert.equal(t.subscription_status, "active");
  assert.equal(t.past_due_since, null);
  ok("atraso: 7 dias de tolerância, depois suspensão, e o pagamento reativa a conta");

  // 17. Cobrança do upgrade vencida: descarta o pedido e não marca a conta como atrasada.
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "equipe" });
  const overdueId = (await getTenant()).pending_plan_payment_id;
  await webhook("PAYMENT_OVERDUE", { payment: { id: overdueId, customer: "cus_test", value: 70, status: "OVERDUE", billingType: "BOLETO" } });
  t = await getTenant();
  assert.equal(t.pending_plan, null);
  assert.equal(t.subscription_status, "active");
  assert.equal(t.plan, "profissional");
  ok("upgrade não pago é descartado sem colocar a conta em atraso");

  // 18. Tela de plano (GET) e cancelamento.
  r = await call(billingRoute.GET, "GET", "/api/painel/billing");
  assert.equal(r.status, 200);
  assert.equal(r.data.billing.planId, "profissional");
  assert.deepEqual(r.data.billing.plans.map((p) => p.relation), ["downgrade", "current", "upgrade"]);
  assert.equal(r.data.billing.whatsapp.limit, 1250);
  ok("GET /billing devolve plano atual, opções, consumo de WhatsApp e pendências");

  await webhook("SUBSCRIPTION_DELETED", { subscription: { id: "sub_test", customer: "cus_test", status: "INACTIVE", value: 69 } });
  assert.equal((await getTenant()).subscription_status, "canceled");
  r = await call(planRoute.POST, "POST", "/api/painel/billing/plan", { plan: "equipe" });
  assert.equal(r.status, 409);
  calls.length = 0;
  r = await call(subscribeRoute.POST, "POST", "/api/painel/billing/subscribe", { billingType: "CREDIT_CARD", plan: "equipe" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(calls.some((x) => x.path === "/checkouts" && x.method === "POST"));
  assert.equal((await getTenant()).plan, "equipe");
  ok("assinatura cancelada pode ser reativada escolhendo o plano");

  console.log("\nFluxo de planos e cobrança: PASS");
} finally {
  await pool.query(`DELETE FROM tenants WHERE id=$1`, [tenantId]).catch(() => {});
  await pool.query(`DELETE FROM accounts WHERE id=$1`, [tenant.account_id]).catch(() => {});
  await pool.query(`DELETE FROM account_users WHERE id=$1`, [member.id]).catch(() => {});
  await pool.query(`DELETE FROM account_document_claims WHERE document='52998224725'`).catch(() => {});
  await pool.end();
  globalThis.fetch = originalFetch;
}
