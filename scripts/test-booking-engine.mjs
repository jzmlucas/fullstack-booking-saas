/**
 * Smoke/integrity suite for the booking subsystem.
 *
 * The previous version imported TypeScript files directly as `.js` modules,
 * which made `npm run test:booking` fail in a clean Node environment.
 * This test intentionally uses only Node + pg so it is executable after
 * `npm ci`, without an extra TS runtime.
 */
import pg from "pg";
import { spawn } from "node:child_process";

const { Pool } = pg;
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL é obrigatório para os testes de booking.");

const pool = new Pool({ connectionString, max: 10 });

function runConcurrencyTest() {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["scripts/test-concurrency.mjs"],
      {
        cwd: process.cwd(),
        env: process.env,
        stdio: "inherit",
      }
    );

    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`test-concurrency.mjs terminou com código ${code}`));
    });
  });
}

async function main() {
  const client = await pool.connect();
  try {
    console.log("=".repeat(72));
    console.log("SUÍTE DE INTEGRIDADE DO SISTEMA DE AGENDAMENTO");
    console.log("=".repeat(72));

    const extension = await client.query(
      `SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'`
    );
    if (!extension.rows[0]) {
      throw new Error(
        "btree_gist não está instalada. A proteção estrutural contra double-booking exige EXCLUDE USING GIST. Instale o pacote PostgreSQL contrib e execute npm run db:migrate novamente."
      );
    }
    console.log("✅ btree_gist instalada — usando EXCLUDE USING GIST");

    const constraints = await client.query(`
      SELECT conname
        FROM pg_constraint
       WHERE conrelid = 'appointments'::regclass
         AND conname IN (
           'sem_sobreposicao',
           'appointments_valid_range',
           'appointments_hold_expiry_valid'
         )
       ORDER BY conname
    `);

    const names = new Set(constraints.rows.map((row) => row.conname));
    for (const name of [
      "appointments_valid_range",
      "appointments_hold_expiry_valid",
    ]) {
      if (!names.has(name)) {
        throw new Error(`Constraint ausente: ${name}`);
      }
      console.log(`✅ ${name}`);
    }

    const overlapProtection = await client.query(`
      SELECT EXISTS (
        SELECT 1 FROM pg_constraint
         WHERE conrelid = 'appointments'::regclass
           AND conname = 'sem_sobreposicao'
      ) AS has_constraint,
      EXISTS (
        SELECT 1 FROM pg_trigger
         WHERE tgrelid = 'appointments'::regclass
           AND tgname = 'trg_appointments_prevent_overlap'
           AND NOT tgisinternal
      ) AS has_trigger
    `);
    if (!overlapProtection.rows[0].has_constraint && !overlapProtection.rows[0].has_trigger) {
      throw new Error("Proteção contra double-booking ausente.");
    }
    console.log("✅ proteção estrutural contra double-booking");

    const columns = await client.query(`
      SELECT column_name
        FROM information_schema.columns
       WHERE table_name = 'appointments'
         AND column_name IN (
           'hold_expires_at',
           'idempotency_key',
           'during'
         )
    `);
    const columnNames = new Set(columns.rows.map((row) => row.column_name));
    for (const name of ["hold_expires_at", "idempotency_key", "during"]) {
      if (!columnNames.has(name)) {
        throw new Error(`Coluna de integridade ausente: ${name}`);
      }
      console.log(`✅ coluna ${name}`);
    }

    console.log("\nExecutando stress test real de concorrência...\n");
  } finally {
    client.release();
  }

  await runConcurrencyTest();
  console.log("\n✅ Suíte de agendamento concluída.");
}

main()
  .catch((error) => {
    console.error("\n❌ Suíte falhou:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
