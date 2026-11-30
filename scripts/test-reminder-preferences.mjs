import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

let databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  const line = readFileSync(".env.local", "utf8").split(/\r?\n/).find((entry) => /^DATABASE_URL=/.test(entry));
  assert.ok(line, "DATABASE_URL não encontrada em .env.local.");
  const localUrl = new URL(line.slice("DATABASE_URL=".length).trim().replace(/^['"]|['"]$/g, ""));
  assert.ok(["localhost", "127.0.0.1", "postgres"].includes(localUrl.hostname), "Use PostgreSQL local.");
  localUrl.hostname = "127.0.0.1";
  localUrl.port = "5432";
  localUrl.pathname = "/folhaagenda_integration_test";
  localUrl.searchParams.set("sslmode", "disable");
  databaseUrl = localUrl.toString();
}
const url = new URL(databaseUrl);
assert.equal(url.pathname, "/folhaagenda_integration_test", "Use somente o banco isolado de integração.");
const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();
try {
  await client.query("BEGIN");
  const fixture = await client.query(`SELECT t.id AS tenant_id,p.id AS professional_id,s.id AS service_id,
    s.name AS service_name,s.version,s.price_cents FROM tenants t
    JOIN professionals p ON p.tenant_id=t.id JOIN professional_services ps ON ps.tenant_id=t.id AND ps.professional_id=p.id
    JOIN services s ON s.tenant_id=t.id AND s.id=ps.service_id WHERE t.slug='fixture-concurrency-valid' LIMIT 1`);
  const other = await client.query(`SELECT id FROM tenants WHERE slug='fixture-concurrency' LIMIT 1`);
  assert.ok(fixture.rows[0] && other.rows[0], "Fixture sintético ausente.");
  const item = fixture.rows[0];
  const phone = `+55${randomBytes(6).toString("hex").replace(/[^0-9]/g, "").padEnd(11, "1").slice(0, 11)}`;
  const customer = await client.query(`INSERT INTO customers(tenant_id,name,phone,consent_messages)
    VALUES($1,'Cliente Teste Lembrete',$2,true) RETURNING id`, [item.tenant_id, phone]);
  const actorId = randomBytes(24).toString("hex");
  const appointment = await client.query(`INSERT INTO appointments(tenant_id,professional_id,service_id,customer_id,
    start_at,end_at,service_name,duration_minutes,price_cents,service_version,status,cancel_token,
    reminder_enabled,reminder_offset_minutes,reminder_channel,hold_actor_id)
    VALUES($1,$2,$3,$4,NOW()+INTERVAL '30 days',NOW()+INTERVAL '30 days 30 minutes',$5,30,$6,$7,'cancelled',$8,true,60,'calendar',$9) RETURNING id`,
    [item.tenant_id, item.professional_id, item.service_id, customer.rows[0].id, item.service_name, item.price_cents, item.version, randomBytes(32).toString("hex"), actorId]);
  const ownList = await client.query(`SELECT id FROM appointments WHERE tenant_id=$1 AND hold_actor_id=$2`, [item.tenant_id, actorId]);
  const otherList = await client.query(`SELECT id FROM appointments WHERE tenant_id=$1 AND hold_actor_id=$2`, [other.rows[0].id, actorId]);
  assert.equal(ownList.rows.length, 1);
  assert.equal(otherList.rows.length, 0, "O mesmo cookie de navegador não pode cruzar tenants.");
  await client.query("SAVEPOINT invalid_offset");
  await assert.rejects(client.query(`UPDATE appointments SET reminder_offset_minutes=15 WHERE id=$1`, [appointment.rows[0].id]),
    (error) => error.code === "23514");
  await client.query("ROLLBACK TO SAVEPOINT invalid_offset");
  await client.query("SAVEPOINT cross_tenant");
  await assert.rejects(client.query(`INSERT INTO appointment_push_subscriptions(tenant_id,appointment_id,subscription_ciphertext)
    VALUES($1,$2,'test')`, [other.rows[0].id, appointment.rows[0].id]), (error) => error.code === "23503");
  await client.query("ROLLBACK TO SAVEPOINT cross_tenant");
  console.log("PASS: preferência de lembrete valida e assinatura Web Push isolada por tenant");
} finally {
  await client.query("ROLLBACK").catch(() => {});
  await client.end();
}
