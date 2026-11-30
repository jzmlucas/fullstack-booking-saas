#!/usr/bin/env node
// Part 34: verify the SQL audit is tenant-filtered and never writes.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const file=readFileSync('lib/club-integrity-audit.ts','utf8');
const sql=[...file.matchAll(/sql: `([\s\S]*?)`/g)].map(x=>x[1]);
assert.equal(sql.length,7,'Expected seven integrity checks');
for(const [i,query] of sql.entries()){
 assert.match(query,/tenant_id\s*=\s*\$1/i,`check ${i} must scope tenant`);
 assert.match(query,/LIMIT \$2/i,`check ${i} must bound results`);
 assert.doesNotMatch(query,/\b(?:UPDATE|DELETE|INSERT|TRUNCATE|ALTER|DROP)\b/i,`check ${i} must be read-only`);
}
console.log('PASS: seven tenant-scoped bounded read-only integrity queries.');
console.log('NOTE: static check only; run integration tests against a test PostgreSQL database.');
