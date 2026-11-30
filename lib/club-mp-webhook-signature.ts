/** Validates Mercado Pago webhook signatures; no financial mutation occurs here. */
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyMpWebhookSignature(input: {
  signature: string | null;
  requestId: string | null;
  dataId: string | null;
  secret: string;
  now?: number;
}): boolean {
  const { signature, requestId, dataId, secret } = input;
  if (!signature || !requestId || !dataId || !secret) return false;
  const values = new Map<string, string>();
  for (const field of signature.split(',')) {
    const pos = field.indexOf('=');
    if (pos < 1) return false;
    const key = field.slice(0, pos).trim();
    if (values.has(key)) return false;
    values.set(key, field.slice(pos + 1).trim());
  }
  const ts = values.get('ts') || '';
  const digest = values.get('v1') || '';
  if (!/^\d{10,13}$/.test(ts) || !/^[a-f\d]{64}$/i.test(digest)) return false;
  // Mercado Pago samples use seconds; other notification families use milliseconds.
  const rawTime = Number(ts);
  const ms = ts.length === 13 ? rawTime : rawTime * 1000;
  if (!Number.isFinite(ms) || Math.abs((input.now ?? Date.now()) - ms) > 10 * 60_000) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const expected = createHmac('sha256', secret).update(manifest).digest();
  const actual = Buffer.from(digest, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
