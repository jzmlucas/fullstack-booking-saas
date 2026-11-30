// Testa as regras puras de planos e cobrança (lib/billing.ts e lib/types.ts).
// Executa com: npm run test:billing (usa tsx)
import assert from "node:assert/strict";
import { PLAN_LIMITS, PLAN_ORDER } from "../lib/types";
import {
  GRACE_DAYS, CANCEL_AFTER_DAYS, MIN_PRORATION_CENTS, addMonths, classifyPlanChange, firstDueDate,
  graceEndsAt, professionalsBlocker, prorationCents, toAsaasDate,
} from "../lib/billing";

// Planos: nomes, preços e cotas de WhatsApp.
assert.deepEqual(PLAN_ORDER, ["essencial", "profissional", "equipe"]);
assert.deepEqual(PLAN_ORDER.map((p) => PLAN_LIMITS[p].name), ["Essencial", "Profissional", "Equipe"]);
assert.deepEqual(PLAN_ORDER.map((p) => PLAN_LIMITS[p].priceMonthly), [29, 69, 139]);
assert.deepEqual(PLAN_ORDER.map((p) => PLAN_LIMITS[p].monthlyWhatsAppQuota), [300, 1250, 3750]);
assert.deepEqual(PLAN_ORDER.map((p) => PLAN_LIMITS[p].maxProfessionals), [1, 5, 15]);

// Cota crescente com o preço: plano maior nunca tem cota menor.
for (let i = 1; i < PLAN_ORDER.length; i++) {
  assert.ok(PLAN_LIMITS[PLAN_ORDER[i]].monthlyWhatsAppQuota > PLAN_LIMITS[PLAN_ORDER[i - 1]].monthlyWhatsAppQuota);
}

// Upgrade x downgrade.
assert.equal(classifyPlanChange("essencial", "profissional"), "upgrade");
assert.equal(classifyPlanChange("equipe", "essencial"), "downgrade");
assert.equal(classifyPlanChange("equipe", "equipe"), "same");

// Proporcional: metade do período, Essencial -> Profissional = metade de R$ 40.
const start = new Date("2026-10-01T00:00:00Z");
const end = new Date("2026-10-31T00:00:00Z");
const mid = new Date("2026-10-16T00:00:00Z");
assert.equal(prorationCents({ from: "essencial", to: "profissional", periodStart: start, periodEnd: end, now: mid }), 2000);
// No primeiro instante cobra a diferença inteira; no último, nada.
assert.equal(prorationCents({ from: "essencial", to: "profissional", periodStart: start, periodEnd: end, now: start }), 4000);
assert.equal(prorationCents({ from: "essencial", to: "profissional", periodStart: start, periodEnd: end, now: end }), 0);
// Antes do período ou depois dele não gera valor absurdo.
assert.equal(prorationCents({ from: "essencial", to: "equipe", periodStart: start, periodEnd: end, now: new Date("2026-09-01T00:00:00Z") }), 11000);
assert.equal(prorationCents({ from: "essencial", to: "equipe", periodStart: start, periodEnd: end, now: new Date("2026-12-01T00:00:00Z") }), 0);
// Período inválido não cobra.
assert.equal(prorationCents({ from: "essencial", to: "equipe", periodStart: end, periodEnd: start, now: mid }), 0);
assert.equal(MIN_PRORATION_CENTS, 500);

// Meses: sem estourar o fim do mês.
assert.equal(addMonths(new Date("2026-01-31T12:00:00Z"), 1).toISOString().slice(0, 10), "2026-02-28");
assert.equal(addMonths(new Date("2026-10-07T12:00:00Z"), 1).toISOString().slice(0, 10), "2026-11-07");
assert.equal(addMonths(new Date("2026-12-15T12:00:00Z"), 1).toISOString().slice(0, 10), "2027-01-15");
assert.equal(addMonths(new Date("2026-03-31T12:00:00Z"), -1).toISOString().slice(0, 10), "2026-02-28");

// Data do Asaas usa o dia de Brasília (01:00 UTC ainda é o dia anterior no Brasil).
assert.equal(toAsaasDate(new Date("2026-10-08T01:00:00Z")), "2026-10-07");

// Primeira cobrança: fim do teste se ainda houver teste, senão amanhã.
const now = new Date("2026-10-07T15:00:00Z");
assert.equal(firstDueDate({ status: "trialing", trialEndsAt: "2026-10-14T15:00:00Z", now }), "2026-10-14");
assert.equal(firstDueDate({ status: "trialing", trialEndsAt: "2026-10-07T20:00:00Z", now }), "2026-10-08");
assert.equal(firstDueDate({ status: "canceled", trialEndsAt: "2026-10-30T00:00:00Z", now }), "2026-10-08");

// Tolerância de atraso.
assert.equal(GRACE_DAYS, 7);
assert.equal(CANCEL_AFTER_DAYS, 30);
assert.equal(graceEndsAt("2026-10-01T00:00:00Z").toISOString(), "2026-10-08T00:00:00.000Z");
assert.equal(graceEndsAt(null), null);

// Downgrade só se couber nos profissionais ativos.
assert.equal(professionalsBlocker("essencial", 1), null);
assert.match(professionalsBlocker("essencial", 3), /Desative 2/);
assert.equal(professionalsBlocker("profissional", 5), null);
assert.match(professionalsBlocker("profissional", 6), /Desative 1/);

console.log("PASS: regras de planos e cobrança");
