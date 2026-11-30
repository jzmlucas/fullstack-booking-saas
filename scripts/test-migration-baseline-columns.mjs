import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getBaselineColumns } from './migration-baseline-columns.mjs';

const sql = fs.readFileSync('db/migrations/001_initial_schema.sql', 'utf8');
const columns = getBaselineColumns(sql);
const panelColumns = columns.get('panel_notifications');
assert.deepEqual(panelColumns, ['id', 'tenant_id', 'appointment_id', 'created_at', 'read_at']);
assert.ok(columns.get('tenants')?.includes('id'));
assert.ok(![...columns.values()].flat().some((name) => /^(REFERENCES|ON)$/i.test(name)));
console.log('Migration baseline column parser: PASS');
