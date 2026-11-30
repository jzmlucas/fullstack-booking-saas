/**
 * Teste de concorrência REAL do PostgreSQL.
 *
 * Diferente do antigo mock em memória, este script abre conexões reais do
 * pool e dispara transações concorrentes contra a mesma vaga.
 *
 * Requisitos:
 *   DATABASE_URL=postgresql://.../folhaagenda_integration_test
 *
 * Opcional:
 *   CONCURRENCY_TEST_REQUESTS=50
 *
 * O teste exige o banco dedicado folhaagenda_integration_test, usa um horário
 * distante no futuro e remove os registros de agendamento ao final.
 *
 * A segunda etapa NÃO usa advisory lock da aplicação: ela depende exclusivamente
 * da EXCLUDE constraint do PostgreSQL. Isso é deliberado: a constraint é a
 * última linha de defesa contra double-booking concorrente.
 */

import pg from "pg";
import crypto from "node:crypto";

const { Pool } = pg;
const requests = Number(process.env.CONCURRENCY_TEST_REQUESTS || 50);
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL é obrigatório para o teste de concorrência.");

const pool = new Pool({
  connectionString,
  max: Math.min(requests + 5, 60),
});

const runId = `concurrency-test:${crypto.randomUUID()}`;

async function loadFixture(client) {
  const { rows } = await client.query(`
    SELECT
      t.id AS tenant_id,
      p.id AS professional_id,
      s.id AS service_id,
      s.version AS service_version
    FROM tenants t
    JOIN professionals p
      ON p.tenant_id = t.id AND p.is_active = true
    JOIN professional_services ps
      ON ps.tenant_id = t.id AND ps.professional_id = p.id
    JOIN services s
      ON s.id = ps.service_id
     AND s.tenant_id = t.id
     AND s.is_active = true
    WHERE t.subscription_status IN ('trialing', 'active')
      AND t.slug = 'fixture-concurrency'
    ORDER BY t.created_at, p.created_at, s.created_at
    LIMIT 1
  `);

  if (!rows[0]) {
    throw new Error(
      "Nenhum tenant/profissional/serviço ativo encontrado para o teste."
    );
  }

  return rows[0];
}

async function cleanup(client, notes) {
  await client.query(
    `DELETE FROM appointments
      WHERE notes = $1`,
    [notes]
  );
}

async function runWithAdvisoryLock(fixture, startAt, endAt) {
  const results = await Promise.all(
    Array.from({ length: requests }, async (_, index) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          `SELECT pg_advisory_xact_lock(
             hashtextextended($1, 0)
           )`,
          [`booking:${fixture.tenant_id}:${fixture.professional_id}`]
        );

        const { rows: conflicts } = await client.query(
          `SELECT id
             FROM appointments
            WHERE tenant_id = $1
              AND professional_id = $2
              AND status IN ('hold', 'confirmed')
              AND (status <> 'hold' OR hold_expires_at > NOW())
              AND tstzrange(start_at,end_at,'[)') &&
                  tstzrange($3::timestamptz,$4::timestamptz,'[)')
            LIMIT 1`,
          [
            fixture.tenant_id,
            fixture.professional_id,
            startAt,
            endAt,
          ]
        );

        if (conflicts.length) {
          await client.query("ROLLBACK");
          return { ok: false, index, reason: "conflict" };
        }

        await client.query(
          `INSERT INTO appointments (
             tenant_id, professional_id, service_id, customer_id,
             start_at, end_at, service_name, duration_minutes, price_cents,
             service_version, status, hold_expires_at, cancel_token, notes
           )
           VALUES (
             $1,$2,$3,NULL,$4,$5,
             'Concurrency Test',30,0,$6,'hold',
             NOW() + INTERVAL '5 minutes',$7,$8
           )`,
          [
            fixture.tenant_id,
            fixture.professional_id,
            fixture.service_id,
            startAt,
            endAt,
            fixture.service_version,
            crypto.randomBytes(32).toString("hex"),
            runId,
          ]
        );

        await client.query("COMMIT");
        return { ok: true, index };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        return { ok: false, index, reason: error.code || error.message };
      } finally {
        client.release();
      }
    })
  );

  return results;
}

async function runDatabaseConstraintOnly(fixture, startAt, endAt) {
  const results = await Promise.all(
    Array.from({ length: requests }, async (_, index) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        await client.query(
          `INSERT INTO appointments (
             tenant_id, professional_id, service_id, customer_id,
             start_at, end_at, service_name, duration_minutes, price_cents,
             service_version, status, hold_expires_at, cancel_token, notes
           )
           VALUES (
             $1,$2,$3,NULL,$4,$5,
             'Constraint Test',30,0,$6,'hold',
             NOW() + INTERVAL '5 minutes',$7,$8
           )`,
          [
            fixture.tenant_id,
            fixture.professional_id,
            fixture.service_id,
            startAt,
            endAt,
            fixture.service_version,
            crypto.randomBytes(32).toString("hex"),
            `${runId}:constraint`,
          ]
        );

        await client.query("COMMIT");
        return { ok: true, index };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        return { ok: false, index, reason: error.code || error.message };
      } finally {
        client.release();
      }
    })
  );

  return results;
}

async function runHoldActorLimitTest(fixture, startAt) {
  const actorId = crypto.randomBytes(24).toString("hex");
  const firstEnd = new Date(new Date(startAt).getTime() + 30 * 60 * 1000).toISOString();
  const secondStart = new Date(new Date(startAt).getTime() + 60 * 60 * 1000).toISOString();
  const secondEnd = new Date(new Date(secondStart).getTime() + 30 * 60 * 1000).toISOString();
  const client = await pool.connect();
  try {
    await client.query(
      `INSERT INTO appointments (
         tenant_id, professional_id, service_id, customer_id,
         start_at, end_at, service_name, duration_minutes, price_cents,
         service_version, status, hold_expires_at, hold_actor_id, cancel_token, notes
       ) VALUES ($1,$2,$3,NULL,$4,$5,'Actor Limit Test',30,0,$6,'hold',
                 NOW() + INTERVAL '5 minutes',$7,$8,$9)`,
      [
        fixture.tenant_id,
        fixture.professional_id,
        fixture.service_id,
        startAt,
        firstEnd,
        fixture.service_version,
        actorId,
        crypto.randomBytes(32).toString("hex"),
        `${runId}:actor-limit`,
      ]
    );

    try {
      await client.query(
        `INSERT INTO appointments (
           tenant_id, professional_id, service_id, customer_id,
           start_at, end_at, service_name, duration_minutes, price_cents,
           service_version, status, hold_expires_at, hold_actor_id, cancel_token, notes
         ) VALUES ($1,$2,$3,NULL,$4,$5,'Actor Limit Test',30,0,$6,'hold',
                   NOW() + INTERVAL '5 minutes',$7,$8,$9)`,
        [
          fixture.tenant_id,
          fixture.professional_id,
          fixture.service_id,
          secondStart,
          secondEnd,
          fixture.service_version,
          actorId,
          crypto.randomBytes(32).toString("hex"),
          `${runId}:actor-limit`,
        ]
      );
      return false;
    } catch (error) {
      return error.code === "P0001";
    }
  } finally {
    await cleanup(client, `${runId}:actor-limit`);
    client.release();
  }
}

async function main() {
  console.log("=".repeat(72));
  console.log("TESTE REAL DE CONCORRÊNCIA · PostgreSQL");
  console.log("=".repeat(72));

  const client = await pool.connect();
  try {
    const database = await client.query("SELECT current_database() AS name");
    if (database.rows[0]?.name !== "folhaagenda_integration_test") {
      throw new Error("Teste de concorrência só pode rodar no banco isolado folhaagenda_integration_test.");
    }
    const extension = await client.query(
      `SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'`
    );
    if (!extension.rows[0]) {
      throw new Error(
        "btree_gist não está instalada; o teste estrutural não pode ser considerado válido sem EXCLUDE USING GIST."
      );
    }

    const exclusion = await client.query(`
      SELECT 1
        FROM pg_constraint
       WHERE conrelid = 'appointments'::regclass
         AND conname = 'sem_sobreposicao'
         AND contype = 'x'
    `);
    if (!exclusion.rows[0]) {
      throw new Error(
        "Constraint estrutural sem_sobreposicao ausente em appointments."
      );
    }

    const fixture = await loadFixture(client);

    // Remove leftovers from an interrupted run before testing either guard.
    await cleanup(client, runId);
    await cleanup(client, `${runId}:constraint`);

    // Horário propositalmente distante para não colidir com dados reais.
    const start = new Date("2099-01-01T10:00:00.000Z");
    const end = new Date(start.getTime() + 30 * 60 * 1000);

    console.log(`Tenant: ${fixture.tenant_id}`);
    console.log(`Profissional: ${fixture.professional_id}`);
    console.log(`Serviço: ${fixture.service_id}`);
    console.log(`Requisições simultâneas: ${requests}`);

    const locked = await runWithAdvisoryLock(
      fixture,
      start.toISOString(),
      end.toISOString()
    );
    const lockedSuccess = locked.filter((r) => r.ok);

    await cleanup(client, runId);

    const constraint = await runDatabaseConstraintOnly(
      fixture,
      start.toISOString(),
      end.toISOString()
    );
    const constraintSuccess = constraint.filter((r) => r.ok);

    const actorLimitBlocked = await runHoldActorLimitTest(
      fixture,
      new Date("2099-01-02T10:00:00.000Z").toISOString()
    );

    console.log("\n--- Advisory Lock + Check/Insert ---");
    console.log(`Aceitas: ${lockedSuccess.length} (esperado: 1)`);
    console.log(`Rejeitadas: ${locked.length - lockedSuccess.length}`);

    console.log("\n--- Proteção estrutural do banco sem Advisory Lock da aplicação ---");
    console.log(`Aceitas: ${constraintSuccess.length} (esperado: 1)`);
    console.log(`Rejeitadas: ${constraint.length - constraintSuccess.length}`);
    console.log(`\n--- Limite de hold ativo por visitante ---`);
    console.log(`Segundo hold em horário diferente foi bloqueado: ${actorLimitBlocked ? "sim" : "não"}`);

    if (lockedSuccess.length !== 1) {
      throw new Error(
        `Falha no protocolo transacional: ${lockedSuccess.length} inserts aceitos.`
      );
    }

    if (constraintSuccess.length !== 1) {
      throw new Error(
        `Falha na proteção estrutural do banco: ${constraintSuccess.length} inserts aceitos.`
      );
    }

    if (!actorLimitBlocked) {
      throw new Error("O limite de um hold ativo por visitante não foi aplicado.");
    }

    console.log("\nPASSOU: zero double-booking confirmado no PostgreSQL.");
  } finally {
    await cleanup(client, runId);
    await cleanup(client, `${runId}:constraint`);
    client.release();
  }
}

main()
  .catch((error) => {
    console.error("\nFALHOU:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
