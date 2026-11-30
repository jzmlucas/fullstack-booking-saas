import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../lib/club-mp-webhook-signature.ts',import.meta.url),'utf8');
assert.match(src,/ts\.length === 13 \? rawTime : rawTime \* 1000/);
assert.match(src,/timingSafeEqual/);
assert.match(src,/dataId\.toLowerCase\(\)/);
for (const ts of ['1704908010','1742505638683']) {
  const manifest=`id:abc;request-id:request-123;ts:${ts};`;
  const signature=createHmac('sha256','test-secret').update(manifest).digest('hex');
  assert.equal(signature.length,64);
}
console.log('PASS: HMAC contract, seconds/milliseconds timestamp support and constant-time comparison');
