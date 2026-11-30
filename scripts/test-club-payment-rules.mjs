import assert from 'node:assert/strict';
import { nextClubPaymentState } from '../lib/club-payment-rules.ts';
assert.equal(nextClubPaymentState('pending','PAYMENT_CONFIRMED'),'confirmed');
assert.equal(nextClubPaymentState('confirmed','PAYMENT_OVERDUE'),'confirmed');
assert.equal(nextClubPaymentState('confirmed','PAYMENT_REFUNDED'),'refunded');
assert.equal(nextClubPaymentState('refunded','PAYMENT_RECEIVED'),'refunded');
assert.equal(nextClubPaymentState('pending','PAYMENT_DELETED'),'canceled');
assert.equal(nextClubPaymentState('canceled','PAYMENT_RECEIVED'),'canceled');
console.log('Club payment transition tests: PASS');
