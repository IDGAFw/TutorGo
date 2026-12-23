export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed';

export interface BookingState {
  status: BookingStatus;
  tutorAcceptedAt: Date | null;
  expiresAt: Date | null;
  startsAt: Date;
  endsAt: Date;
}

/** Pure guards of the booking lifecycle (docs/06-requirements.md, "Booking and payment lifecycle"). */
export const canTutorAccept = (b: BookingState, now: Date) =>
  b.status === 'pending' && !b.tutorAcceptedAt && !!b.expiresAt && b.expiresAt > now;

export const canDecline = (b: BookingState, now: Date) => b.status === 'pending' && (!b.expiresAt || b.expiresAt > now);

export const canCancel = (b: BookingState, now: Date) =>
  b.status === 'pending' || (b.status === 'confirmed' && b.startsAt > now);

export const canComplete = (b: BookingState, now: Date) => b.status === 'confirmed' && b.endsAt <= now;

export const canPay = (b: BookingState, now: Date) =>
  b.status === 'pending' && !!b.tutorAcceptedAt && !!b.expiresAt && b.expiresAt > now;

/** Response deadline: tutor has `hours` to answer, bounded by lesson start. */
export const responseDeadline = (now: Date, startsAt: Date, hours: number) =>
  new Date(Math.min(now.getTime() + hours * 3600_000, startsAt.getTime()));

/** Payment deadline after acceptance: `minutes` to pay, bounded by lesson start. */
export const paymentDeadline = (now: Date, startsAt: Date, minutes: number) =>
  new Date(Math.min(now.getTime() + minutes * 60_000, startsAt.getTime()));

export const priceFor = (hourlyPrice: number, durationMinutes: number) => Math.round((hourlyPrice * durationMinutes) / 60);
