import { createHmac, timingSafeEqual } from 'crypto';

export const sign = (rawBody: string | Buffer, secret: string) =>
  createHmac('sha256', secret).update(rawBody).digest('hex');

/** Constant-time check of the provider's HMAC-SHA256 signature over the raw request body. */
export function verifySignature(rawBody: string | Buffer, signature: string | undefined, secret: string): boolean {
  if (!signature) return false;
  const expected = Buffer.from(sign(rawBody, secret), 'hex');
  let given: Buffer;
  try {
    given = Buffer.from(signature, 'hex');
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}
