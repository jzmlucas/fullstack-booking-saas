import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const route=readFileSync('app/api/webhooks/clubes/mercadopago/route.ts','utf8');
const proxy=readFileSync('proxy.ts','utf8');
for(const needle of ['verifyClubMpSignature','merchantMpFetch','collector_id','amount_cents',"provider:'mercadopago'",'club_merchant_mercadopago_accounts'])assert(route.includes(needle),needle);
assert(proxy.includes('"/api/webhooks/clubes/mercadopago"'));
console.log('PASS: Mercado Pago webhook contract and proxy exemption');
