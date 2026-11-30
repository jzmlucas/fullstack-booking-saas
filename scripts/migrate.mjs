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
    // 3. Scan migrations folder
    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const baselineChecksum = crypto.createHash('sha256')
      .update(fs.readFileSync(path.join(MIGRATIONS_DIR, baselineName), 'utf-8')).digest('hex');
    const legacyMigrationNames = new Set(files.flatMap((file) => {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');
      return [...sql.matchAll(/^-- Source: (\d{3}_[a-z0-9_]+\.sql)$/gm)].map((match) => match[1]);
    }));
    // Legacy entries are moved out of the active ledger after validating the
    // current schema. Their checksums and timestamps remain archived.
    const foldedHistoricalNames = new Set([
      '002_seed_initial_data.sql',
      '010_seed_demo_fixed.sql',
      '046_club_member_portal.sql',
    ]);
    const unknownApplied = appliedRows.filter((row) => !files.includes(row.name) && row.name !== baselineName
      && !legacyMigrationNames.has(row.name) && !foldedHistoricalNames.has(row.name));
    if (unknownApplied.length > 0) {
      throw new Error(`Histórico contém migrations sem equivalente neste release: ${unknownApplied.map((row) => row.name).join(', ')}`);
    }
    const baselineRow = appliedRows.find((row) => row.name === baselineName);
    const legacyRows = appliedRows.filter((row) => !files.includes(row.name) && row.name !== baselineName);
    const baselineMismatch = Boolean(baselineRow && baselineRow.checksum !== baselineChecksum);
    const needsLegacyReconciliation = legacyRows.some((row) =>
      legacyMigrationNames.has(row.name) || foldedHistoricalNames.has(row.name)) || baselineMismatch;
    if (needsLegacyReconciliation) {
      await client.query('BEGIN');
      try {
        await assertLegacySchemaEquivalent(client);
        await client.query(`CREATE TABLE IF NOT EXISTS _schema_migrations_legacy (
          name VARCHAR(255) PRIMARY KEY,
          checksum VARCHAR(64) NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL,
          archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        for (const row of legacyRows) {
          await client.query(`INSERT INTO _schema_migrations_legacy(name,checksum,applied_at)
            VALUES($1,$2,$3) ON CONFLICT(name) DO NOTHING`, [row.name,row.checksum,row.applied_at]);
          await client.query('DELETE FROM _schema_migrations WHERE name=$1', [row.name]);
        }
        if (baselineMismatch) {
          await client.query(`INSERT INTO _schema_migrations_legacy(name,checksum,applied_at)
            VALUES($1,$2,$3) ON CONFLICT(name) DO NOTHING`, [baselineName,baselineRow.checksum,baselineRow.applied_at]);
          await client.query('DELETE FROM _schema_migrations WHERE name=$1', [baselineName]);
        }
        if (!baselineRow || baselineMismatch) {
          await client.query('INSERT INTO _schema_migrations(name,checksum) VALUES($1,$2)', [baselineName,baselineChecksum]);
        }
        await client.query('COMMIT');
        appliedMap.set(baselineName, baselineChecksum);
        for (const row of legacyRows) appliedMap.delete(row.name);
        console.log('  [OK] Histórico legado arquivado; ledger ativo atualizado para este release.');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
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

async function assertLegacySchemaEquivalent(client) {
  const requiredRelations = [
    'tenants', 'tenant_members', 'professionals', 'services', 'professional_services', 'appointments',
    'customers', 'tenant_settings', 'chatbot_settings', 'chatbot_conversations', 'chatbot_messages',
    'chatbot_knowledge_chunks', 'chatbot_rate_limits',
  ];
  const relations = await client.query(`SELECT c.relname AS name FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')`);
  const relationNames = new Set(relations.rows.map((row) => row.name));
  const missing = requiredRelations.filter((name) => !relationNames.has(name));
  if (missing.length) throw new Error(`Schema legado incompleto; tabelas ausentes: ${missing.join(', ')}`);

  const baseline = fs.readFileSync(path.join(MIGRATIONS_DIR, '001_initial_schema.sql'), 'utf-8');
  const requiredColumns = new Map();
  const tablePattern = /CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*?)\n\);/gi;
  for (const match of baseline.matchAll(tablePattern)) {
    const table = match[1];
    const body = match[2];
    const columns = body.split('\n').flatMap((line) => {
      const column = line.match(/^\s{2,}([a-z_][a-z0-9_]*)\s+/i);
      if (!column || /^(?:CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|EXCLUDE)\b/i.test(column[1])) return [];
      return [column[1]];
    });
    if (columns.length) requiredColumns.set(table, columns);
  }
  const existingColumns = await client.query(`SELECT table_name,column_name FROM information_schema.columns
    WHERE table_schema='public'`);
  const columnMap = new Map();
  for (const row of existingColumns.rows) {
    if (!columnMap.has(row.table_name)) columnMap.set(row.table_name, new Set());
    columnMap.get(row.table_name).add(row.column_name);
  }
  const absent = [];
  for (const [table, columns] of requiredColumns) {
    for (const column of columns) {
      if (!columnMap.get(table)?.has(column)) absent.push(`${table}.${column}`);
    }
  }
  for (const name of requiredRelations) {
    if (!requiredColumns.has(name)) throw new Error(`Baseline sem definicao necessaria para validar ${name}.`);
  }
  if (absent.length) throw new Error(`Schema legado diverge do baseline; colunas ausentes: ${absent.slice(0, 20).join(', ')}`);

  const billing = await client.query(`SELECT column_default FROM information_schema.columns
    WHERE table_schema='public' AND table_name='tenants' AND column_name='billing_cycle'`);
  const constraint = await client.query(`SELECT pg_get_constraintdef(c.oid) AS definition FROM pg_constraint c
    WHERE c.conrelid='public.tenants'::regclass AND c.conname='tenants_billing_cycle_check'`);
  if (!billing.rows[0]?.column_default?.includes('monthly')
      || !constraint.rows[0]?.definition?.includes('monthly')
      || !constraint.rows[0]?.definition?.includes('annual')) {
    throw new Error('Schema legado ainda não concluiu a normalização de billing_cycle; aplique a migration legada 087 antes deste release.');
  }
  const uppercaseCycles = await client.query(`SELECT count(*)::int AS count FROM tenants WHERE billing_cycle IN ('MONTHLY','YEARLY')`);
  if (uppercaseCycles.rows[0].count > 0) {
    throw new Error('Dados legados ainda contêm billing_cycle em maiúsculas; normalize-os antes de registrar o baseline.');
  }
}

runMigrations();
