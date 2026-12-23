import { sign, verifySignature } from './signature';

describe('webhook signature', () => {
  const body = JSON.stringify({ eventId: 'e1', amount: 2000 });
  it('accepts a correct signature', () => expect(verifySignature(body, sign(body, 's3cret'), 's3cret')).toBe(true));
  it('rejects a wrong secret', () => expect(verifySignature(body, sign(body, 'other'), 's3cret')).toBe(false));
  it('rejects a tampered body', () => expect(verifySignature(body.replace('2000', '1'), sign(body, 's3cret'), 's3cret')).toBe(false));
  it('rejects missing or malformed signatures', () => {
    expect(verifySignature(body, undefined, 's3cret')).toBe(false);
    expect(verifySignature(body, 'zz', 's3cret')).toBe(false);
    expect(verifySignature(body, '', 's3cret')).toBe(false);
  });
});
