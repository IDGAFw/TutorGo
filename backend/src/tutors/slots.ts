import { DateTime } from 'luxon';

export interface Window {
  weekday: number; // ISO 1 = Monday .. 7 = Sunday
  start: string; // 'HH:mm' or 'HH:mm:ss' in tutor's local time
  end: string;
}

export interface Interval {
  start: Date;
  end: Date;
}

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** Half-open interval overlap: adjacent intervals do not overlap (docs/06-requirements.md). */
export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * True when [start, end) lies entirely inside one weekly window on one local calendar day
 * of the tutor's time zone.
 */
export function isWithinAvailability(windows: Window[], zone: string, start: Date, end: Date): boolean {
  const s = DateTime.fromJSDate(start, { zone });
  const e = DateTime.fromJSDate(end, { zone });
  if (!s.isValid || !e.isValid || end <= start) return false;
  // end exactly at local midnight belongs to the previous day
  const sameDay = s.hasSame(e, 'day') || (e.hour === 0 && e.minute === 0 && e.second === 0 && e.diff(s, 'hours').hours <= 24 && s.plus({ days: 1 }).hasSame(e, 'day'));
  if (!sameDay) return false;
  const sMin = s.hour * 60 + s.minute;
  const eMin = s.hasSame(e, 'day') ? e.hour * 60 + e.minute : 24 * 60;
  return windows.some((w) => w.weekday === s.weekday && sMin >= toMinutes(w.start) && eMin <= toMinutes(w.end));
}

export interface SlotQuery {
  windows: Window[];
  zone: string;
  from: Date;
  to: Date;
  durationMinutes: number;
  busy: Interval[];
  now: Date;
}

/**
 * Generates bookable start times: for every local day between from and to, steps through each weekly
 * window in `durationMinutes` increments, dropping slots in the past, overlapping bookings/time off.
 */
export function generateSlots(q: SlotQuery): Interval[] {
  const out: Interval[] = [];
  const first = DateTime.fromJSDate(q.from, { zone: q.zone }).startOf('day');
  const last = DateTime.fromJSDate(q.to, { zone: q.zone }).startOf('day');
  for (let day = first; day <= last; day = day.plus({ days: 1 })) {
    for (const w of q.windows.filter((x) => x.weekday === day.weekday)) {
      const wStart = toMinutes(w.start);
      const wEnd = toMinutes(w.end);
      for (let m = wStart; m + q.durationMinutes <= wEnd; m += q.durationMinutes) {
        const s = day.plus({ minutes: m }).toJSDate();
        const e = day.plus({ minutes: m + q.durationMinutes }).toJSDate();
        if (s <= q.now || s < q.from || e > q.to) continue;
        const slot = { start: s, end: e };
        if (q.busy.some((b) => overlaps(slot, b))) continue;
        out.push(slot);
      }
    }
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}
