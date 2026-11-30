import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIGRATIONS_DIR = path.join(__dirname, '../db/migrations');

const migrationName = process.argv[2];
if (!migrationName) {
  console.error('Uso: node scripts/create-migration.mjs <nome_da_migracao>');
  console.error('Exemplo: npm run db:new add_customer_notes');
  process.exit(1);
}

const existingFiles = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql'));
const nextNumber = String(existingFiles.length + 1).padStart(3, '0');
const cleanName = migrationName.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
const filename = `${nextNumber}_${cleanName}.sql`;
const filePath = path.join(MIGRATIONS_DIR, filename);

const template = `-- ============================================================================
-- Migração ${nextNumber}: ${cleanName.replace(/_/g, ' ').toUpperCase()}
-- Criada em: ${new Date().toISOString()}
-- ============================================================================

-- Escreva suas queries SQL aqui:
-- ALTER TABLE ...
-- CREATE TABLE ...

`;

fs.writeFileSync(filePath, template, 'utf-8');
console.log(`✅ Nova migração criada: db/migrations/${filename}`);
