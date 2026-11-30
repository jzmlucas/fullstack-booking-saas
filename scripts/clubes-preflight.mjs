#!/usr/bin/env node
// Part 33: non-destructive structural preflight. No secrets printed, no DB mutations.
import { existsSync,readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const files=[
 'db/migrations/001_initial_schema.sql',
 'lib/club-credits.ts',
 'lib/club-merchant-asaas.ts',
 'lib/club-checkout.ts',
 'lib/club-integrity-audit.ts',
 'app/api/painel/clubes/integridade/route.ts',
];
let failures=0;
for(const path of files){
 const ok=existsSync(resolve(path));
 process.stdout.write(`${ok?'OK':'MISSING'} ${path}\n`);
 if(!ok) failures++;
}
const pkg=JSON.parse(readFileSync('package.json','utf8'));
for(const dependency of ['next','pg','zod']){
 const ok=Boolean(pkg.dependencies?.[dependency]||pkg.devDependencies?.[dependency]);
 process.stdout.write(`${ok?'OK':'MISSING'} dependency ${dependency}\n`);
 if(!ok)failures++;
}
const secrets=['CLUB_ASAAS_ENCRYPTION_KEY'];
for(const key of secrets){
 const present=Boolean(process.env[key]);
 process.stdout.write(`${present?'SET':'UNSET'} environment ${key} (value hidden)\n`);
 // Do not fail local dev for missing production-only secret.
}
if(failures){console.error(`${failures} structural preflight issue(s)`);process.exitCode=1;}
else console.log('Structural preflight passed; this does NOT validate migrations or runtime behavior.');
