import { createHmac, timingSafeEqual } from 'node:crypto';

/** Mercado Pago x-signature: ts=<unix milliseconds>,v1=<hex HMAC>. */
export function verifyClubMpSignature(args: {signature: string | null; requestId: string | null; dataId: string | null; secret: string; now?: number}): boolean {
  const {signature, requestId, dataId, secret} = args;
  if (!signature || !requestId || !dataId || !secret || !/^\d{1,30}$/.test(dataId) || !/^[\w-]{1,180}$/.test(requestId)) return false;
  const parts = signature.split(',').map(x => x.trim());
  const timestamps = parts.filter(x => x.startsWith('ts='));
  const versions = parts.filter(x => x.startsWith('v1='));
  if (timestamps.length !== 1 || versions.length !== 1) return false;
  const ts = timestamps[0].slice(3);
  const hex = versions[0].slice(3);
  if (!/^\d{10,13}$/.test(ts) || !/^[a-f0-9]{64}$/i.test(hex)) return false;
  const timestamp = Number(ts) * (ts.length === 10 ? 1000 : 1);
  if (!Number.isSafeInteger(timestamp) || Math.abs((args.now ?? Date.now()) - timestamp) > 5 * 60_000) return false;
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const expected = createHmac('sha256', secret).update(manifest).digest();
  return timingSafeEqual(expected, Buffer.from(hex, 'hex'));
}
