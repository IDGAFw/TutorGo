import { generateSlots, isWithinAvailability, overlaps } from './slots';

const zone = 'Asia/Almaty'; // UTC+5, no DST
const windows = [{ weekday: 1, start: '10:00', end: '13:00' }]; // Mondays
const d = (iso: string) => new Date(iso);

describe('overlaps (half-open intervals)', () => {
  it('adjacent intervals do not overlap', () => {
    expect(overlaps({ start: d('2026-12-07T10:00Z'), end: d('2026-12-07T11:00Z') }, { start: d('2026-12-07T11:00Z'), end: d('2026-12-07T12:00Z') })).toBe(false);
  });
  it('partially overlapping intervals overlap', () => {
    expect(overlaps({ start: d('2026-12-07T10:00Z'), end: d('2026-12-07T11:00Z') }, { start: d('2026-12-07T10:30Z'), end: d('2026-12-07T11:30Z') })).toBe(true);
  });
});

describe('isWithinAvailability', () => {
  // Monday 2026-12-07 10:00 Almaty == 05:00 UTC
  it('accepts a lesson inside the window (UTC → tutor local conversion)', () => {
    expect(isWithinAvailability(windows, zone, d('2026-12-07T05:00Z'), d('2026-12-07T06:00Z'))).toBe(true);
  });
  it('rejects a lesson that starts before the window', () => {
    expect(isWithinAvailability(windows, zone, d('2026-12-07T04:30Z'), d('2026-12-07T05:30Z'))).toBe(false);
  });
  it('rejects a lesson that ends after the window', () => {
    expect(isWithinAvailability(windows, zone, d('2026-12-07T07:30Z'), d('2026-12-07T08:30Z'))).toBe(false);
  });
  it('rejects another weekday', () => {
    expect(isWithinAvailability(windows, zone, d('2026-12-08T05:00Z'), d('2026-12-08T06:00Z'))).toBe(false);
  });
  it('a window ending at 24:00 accepts a lesson ending at local midnight', () => {
    const w = [{ weekday: 1, start: '22:00', end: '24:00' }];
    expect(isWithinAvailability(w, zone, d('2026-12-07T18:00Z'), d('2026-12-07T19:00Z'))).toBe(true);
  });
});

describe('generateSlots', () => {
  const base = { windows, zone, from: d('2026-12-06T19:00Z'), to: d('2026-12-08T19:00Z'), durationMinutes: 60, busy: [], now: d('2026-12-01T00:00Z') };
  it('produces hourly slots inside the window only', () => {
    const slots = generateSlots(base);
    expect(slots.map((s) => s.start.toISOString())).toEqual(['2026-12-07T05:00:00.000Z', '2026-12-07T06:00:00.000Z', '2026-12-07T07:00:00.000Z']);
  });
  it('excludes booked and time-off intervals', () => {
    const busy = [{ start: d('2026-12-07T06:00Z'), end: d('2026-12-07T07:00Z') }];
    expect(generateSlots({ ...base, busy }).map((s) => s.start.toISOString())).toEqual(['2026-12-07T05:00:00.000Z', '2026-12-07T07:00:00.000Z']);
  });
  it('excludes slots in the past', () => {
    expect(generateSlots({ ...base, now: d('2026-12-07T05:30Z') }).length).toBe(2);
  });
  it('returns nothing without availability', () => {
    expect(generateSlots({ ...base, windows: [] })).toEqual([]);
  });
});
