import pg from 'pg';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Helper to load .env / .env.local without external dependencies
function loadEnv() {
  const envFiles = [
    path.join(__dirname, '../.env.local'),
    path.join(__dirname, '../.env'),
  ];

  for (const file of envFiles) {
    if (fs.existsSync(file)) {
      const content = fs.readFileSync(file, 'utf-8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
          const idx = trimmed.indexOf('=');
          const key = trimmed.substring(0, idx).trim();
          let val = trimmed.substring(idx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          if (!process.env[key]) {
            process.env[key] = val;
          }
        }
      }
    }
  }
}

loadEnv();

const MIGRATIONS_DIR = path.join(__dirname, '../db/migrations');

async function runMigrations() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL é obrigatório para migrations.");
  console.log('================================================================');
  console.log('SISTEMA DE VERSIONAMENTO E MIGRAÇÃO DE BANCO DE DADOS');
  console.log('================================================================');
  console.log(`Conectando em: ${connectionString.replace(/:[^:@]+@/, ':***@')}`);

  const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 10000 });
  let client;
  let migrationLockAcquired = false;
  const lockKey = 'folhaagenda:schema-migrations';

  try {
    console.log('Conectando ao PostgreSQL...');
    client = await pool.connect();
    console.log(`PostgreSQL conectado: ${client.database || 'postgres'}`);

    // Serialize migration runners so two deploys/processes cannot apply the same migration concurrently.
    // hashtext returns int4; casting to bigint selects pg_advisory_lock(bigint) unambiguously.
    console.log('Adquirindo lock global de migrations...');
    await client.query('SELECT pg_advisory_lock(hashtext($1)::bigint)', [lockKey]);
    migrationLockAcquired = true;
    console.log('Lock global adquirido.');

    // 1. Ensure migrations control table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS _schema_migrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) UNIQUE NOT NULL,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // 2. Read existing applied migrations
    const { rows: appliedRows } = await client.query('SELECT name, checksum FROM _schema_migrations ORDER BY id ASC');
    const appliedMap = new Map(appliedRows.map((r) => [r.name, r.checksum]));
    const baselineName = '001_initial_schema.sql';
    if (appliedRows.length > 0 && !appliedMap.has(baselineName)) {
      throw new Error(
        'Banco com histórico anterior à v1.0.0. O baseline único é apenas para bancos novos; ' +
        'preserve o banco e siga o plano de transição em docs/ci-cd.md.'
      );
    }
    // 3. Scan migrations folder
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const unknownApplied = appliedRows.filter((row) => !files.includes(row.name));
    if (unknownApplied.length > 0) {
      throw new Error('Banco com migrations fora do baseline v1.0.0. Preserve o banco e siga docs/ci-cd.md.');
    }

    console.log(`Encontradas ${files.length} migrações no diretório db/migrations/`);

    let appliedCount = 0;

    for (const file of files) {
      if (appliedMap.has(file)) {
        const filePath = path.join(MIGRATIONS_DIR, file);
        const currentChecksum = crypto
          .createHash('sha256')
          .update(fs.readFileSync(filePath, 'utf-8'))
          .digest('hex');
        const storedChecksum = appliedMap.get(file);
        if (storedChecksum !== currentChecksum) {
          throw new Error(
            `Checksum divergente em ${file}. A migração já aplicada foi alterada. ` +
            `Restaure o arquivo original ou crie uma nova migração.`
          );
        }
        console.log(`  [OK] ${file} (já aplicada)`);
        continue;
      }

      console.log(`  [EXECUTANDO] ${file}...`);
      const filePath = path.join(MIGRATIONS_DIR, file);
      const sql = fs.readFileSync(filePath, 'utf-8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');

      // Execute migration in a transaction
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          'INSERT INTO _schema_migrations (name, checksum) VALUES ($1, $2)',
          [file, checksum]
        );
        await client.query('COMMIT');
        console.log(`  ✅ [SUCESSO] ${file} aplicada com sucesso!`);
        appliedMap.set(file, checksum);
        appliedCount++;
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`  ❌ [ERRO] Falha ao aplicar ${file}:`, err.message);
        throw err;
      }
    }

    if (appliedCount === 0) {
      console.log('\n✨ Banco de dados já está 100% atualizado na última versão!');
    } else {
      console.log(`\n🎉 ${appliedCount} novas migrações aplicadas com sucesso!`);
    }

    if (migrationLockAcquired) {
      await client.query('SELECT pg_advisory_unlock(hashtext($1)::bigint)', [lockKey]).catch((unlockError) => {
        console.warn(`Aviso: não foi possível liberar o lock de migrations: ${unlockError.message}`);
      });
    }
    if (client) client.release();
  } catch (err) {
    console.error('\nErro durante o processo de migração:');
    console.error(`  Mensagem : ${err?.message || '(sem mensagem)'}`);
    console.error(`  Código   : ${err?.code || '(sem código)'}`);
    if (err?.detail) console.error(`  Detalhe  : ${err.detail}`);
    if (err?.hint) console.error(`  Hint     : ${err.hint}`);
    if (err?.where) console.error(`  Onde     : ${err.where}`);
    if (err?.routine) console.error(`  Rotina   : ${err.routine}`);
    console.error(`  Stack    : ${err?.stack || '(sem stack)'}`);
    if (client && migrationLockAcquired) {
      await client.query('SELECT pg_advisory_unlock(hashtext($1)::bigint)', [lockKey]).catch(() => {});
    }
    if (client) client.release();
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

runMigrations();
