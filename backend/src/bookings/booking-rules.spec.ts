import { BookingState, canCancel, canComplete, canDecline, canPay, canTutorAccept, paymentDeadline, priceFor, responseDeadline } from './booking-rules';

const now = new Date('2026-12-01T10:00:00Z');
const h = (n: number) => new Date(now.getTime() + n * 3600_000);
const mk = (p: Partial<BookingState>): BookingState => ({ status: 'pending', tutorAcceptedAt: null, expiresAt: h(24), startsAt: h(48), endsAt: h(49), ...p });

describe('booking lifecycle guards', () => {
  it('tutor can accept a fresh pending request only once', () => {
    expect(canTutorAccept(mk({}), now)).toBe(true);
    expect(canTutorAccept(mk({ tutorAcceptedAt: now }), now)).toBe(false);
  });
  it('cannot accept an expired request or a non-pending one', () => {
    expect(canTutorAccept(mk({ expiresAt: h(-1) }), now)).toBe(false);
    expect(canTutorAccept(mk({ status: 'cancelled' }), now)).toBe(false);
  });
  it('payment requires tutor acceptance and an unexpired deadline', () => {
    expect(canPay(mk({}), now)).toBe(false); // not accepted yet
    expect(canPay(mk({ tutorAcceptedAt: now }), now)).toBe(true);
    expect(canPay(mk({ tutorAcceptedAt: now, expiresAt: h(-0.1) }), now)).toBe(false);
    expect(canPay(mk({ tutorAcceptedAt: now, status: 'cancelled' }), now)).toBe(false);
  });
  it('decline only while pending', () => {
    expect(canDecline(mk({}), now)).toBe(true);
    expect(canDecline(mk({ status: 'confirmed' }), now)).toBe(false);
  });
  it('confirmed bookings can be cancelled only before the lesson starts', () => {
    expect(canCancel(mk({ status: 'confirmed' }), now)).toBe(true);
    expect(canCancel(mk({ status: 'confirmed', startsAt: h(-2), endsAt: h(-1) }), now)).toBe(false);
    expect(canCancel(mk({ status: 'completed' }), now)).toBe(false);
  });
  it('completion requires a confirmed booking whose end time has passed', () => {
    expect(canComplete(mk({ status: 'confirmed' }), now)).toBe(false);
    expect(canComplete(mk({ status: 'confirmed', startsAt: h(-2), endsAt: h(-1) }), now)).toBe(true);
    expect(canComplete(mk({ status: 'pending', startsAt: h(-2), endsAt: h(-1) }), now)).toBe(false);
  });
});

describe('deadlines and price snapshot', () => {
  it('response deadline is bounded by lesson start', () => {
    expect(responseDeadline(now, h(48), 24)).toEqual(h(24));
    expect(responseDeadline(now, h(2), 24)).toEqual(h(2));
  });
  it('payment deadline is 15 minutes, bounded by lesson start', () => {
    expect(paymentDeadline(now, h(48), 15)).toEqual(new Date(now.getTime() + 15 * 60_000));
    expect(paymentDeadline(now, new Date(now.getTime() + 5 * 60_000), 15)).toEqual(new Date(now.getTime() + 5 * 60_000));
  });
  it('price scales by duration', () => {
    expect(priceFor(2000, 60)).toBe(2000);
    expect(priceFor(2000, 90)).toBe(3000);
    expect(priceFor(1999, 30)).toBe(1000);
  });
});
