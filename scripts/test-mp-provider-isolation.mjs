import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const sync=readFileSync('lib/club-payment-sync.ts','utf8');
const settlement=readFileSync('lib/club-payment-settlement.ts','utf8');
assert.match(sync,/s.payment_provider=\$3/);
assert.match(sync,/provider=\$3 AND provider_payment_id=\$2/);
assert.match(settlement,/p.provider=\$3 AND p.provider_payment_id=\$2/);
assert.match(settlement,/provider \|\| 'asaas'/);
console.log('PASS: provider-scoped payment sync and settlement');
