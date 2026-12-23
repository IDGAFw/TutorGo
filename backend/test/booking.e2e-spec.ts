import { auth, futureStart, http, makeTutor, newKey, pool, postWebhook, register, requestBooking, startApp, stopApp } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

const accept = (t: any, id: string) => http().post(`/bookings/${id}/accept`).set(auth(t.token));

async function accepted(hour: number, day = 3) {
  const tutor = await makeTutor();
  const student = await register('student');
  const b = (await requestBooking(student, tutor, futureStart(day, hour)).expect(201)).body;
  await accept(tutor, b.id).expect(201);
  return { tutor, student, id: b.id as string };
}

describe('T-09 booking request', () => {
  it('creates one pending booking with price snapshot; retry with same key returns it; overlap → 409; adjacency allowed', async () => {
    const tutor = await makeTutor({ rate: 2400 });
    const s1 = await register('student');
    const s2 = await register('student');
    const start = futureStart(4, 10);
    const key = newKey();
    const r1 = await requestBooking(s1, tutor, start, { clientRequestKey: key }).expect(201);
    expect(r1.body).toMatchObject({ status: 'pending', priceAmount: 2400, durationMinutes: 60, tutorAcceptedAt: null });
    const r2 = await requestBooking(s1, tutor, start, { clientRequestKey: key }).expect(201);
    expect(r2.body.id).toBe(r1.body.id);
    expect((await pool.query('SELECT count(*) FROM bookings WHERE tutor_id = $1', [tutor.id])).rows[0].count).toBe('1');

    await requestBooking(s2, tutor, start).expect(409);
    await requestBooking(s2, tutor, new Date(start.getTime() + 30 * 60_000)).expect(409); // partial overlap
    await requestBooking(s2, tutor, new Date(start.getTime() + 3600_000)).expect(201); // adjacent: allowed
    await requestBooking(s2, tutor, new Date(start.getTime() - 3600_000)).expect(201);
    await requestBooking(s2, tutor, new Date(Date.now() - 3600_000)).expect(400); // past
    await requestBooking(s2, tutor, futureStart(5, 12), { format: 'hybrid' }).expect(400);
    const other = await makeTutor({ formats: ['online'] });
    await requestBooking(s2, other, futureStart(5, 12), { format: 'offline' }).expect(400);
  });

  it('rejects slots outside availability or inside time off (T-08)', async () => {
    const t = await makeTutor();
    await http().put('/tutor/me/availability').set(auth(t.token)).send({ windows: [1,2,3,4,5,6,7].map((weekday) => ({ weekday, start: '10:00', end: '13:00' })) }).expect(200);
    const s = await register('student');
    const day = futureStart(6, 0);
    await requestBooking(s, t, new Date(day.getTime() + 1 * 3600_000)).expect(400); // 06:00 local
    await requestBooking(s, t, new Date(day.getTime() + 7.5 * 3600_000)).expect(400); // ends after window
    await http().post('/tutor/me/time-off').set(auth(t.token)).send({ startsAt: new Date(day.getTime() + 5 * 3600_000).toISOString(), endsAt: new Date(day.getTime() + 6 * 3600_000).toISOString() }).expect(201);
    await requestBooking(s, t, new Date(day.getTime() + 5 * 3600_000)).expect(400);
    await requestBooking(s, t, new Date(day.getTime() + 6 * 3600_000)).expect(201);
  });
});

describe('T-10 lifecycle transitions', () => {
  it('accept does not confirm; decline/cancel record reasons; only owner acts; unauthorised completion rejected', async () => {
    const tutor = await makeTutor();
    const student = await register('student');
    const stranger = await register('student');
    const otherTutor = await makeTutor();
    const b = (await requestBooking(student, tutor, futureStart(3, 8)).expect(201)).body;

    await http().get(`/bookings/${b.id}`).set(auth(stranger.token)).expect(404); // T-03: no disclosure
    await accept(otherTutor, b.id).expect(404);
    await http().post(`/bookings/${b.id}/accept`).set(auth(student.token)).expect(403);
    const acc = await accept(tutor, b.id).expect(201);
    expect(acc.body.status).toBe('pending');
    expect(acc.body.tutorAcceptedAt).not.toBeNull();
    await accept(tutor, b.id).expect(409);
    await http().post(`/bookings/${b.id}/complete`).set(auth(tutor.token)).expect(409);
    await http().post(`/bookings/${b.id}/cancel`).set(auth(stranger.token)).send({ reason: 'x' }).expect(404);
    await http().post(`/bookings/${b.id}/cancel`).set(auth(student.token)).send({}).expect(400);
    const cancelled = await http().post(`/bookings/${b.id}/cancel`).set(auth(student.token)).send({ reason: 'changed my mind' }).expect(201);
    expect(cancelled.body).toMatchObject({ status: 'cancelled', cancelReason: 'changed my mind' });
    await requestBooking(stranger, tutor, futureStart(3, 8)).expect(201); // slot released

    const b2 = (await requestBooking(student, tutor, futureStart(3, 15)).expect(201)).body;
    const dec = await http().post(`/bookings/${b2.id}/decline`).set(auth(tutor.token)).send({ reason: 'busy' }).expect(201);
    expect(dec.body.status).toBe('cancelled');
    expect(dec.body.cancelReason).toContain('busy');
    await http().post(`/bookings/${b2.id}/decline`).set(auth(tutor.token)).send({ reason: 'again' }).expect(409);
  });

  it('expired holds release the slot and cannot be accepted or paid', async () => {
    const tutor = await makeTutor();
    const s1 = await register('student');
    const s2 = await register('student');
    const start = futureStart(3, 9);
    const b = (await requestBooking(s1, tutor, start).expect(201)).body;
    await pool.query(`UPDATE bookings SET expires_at = now() - interval '1 minute' WHERE id = $1`, [b.id]);
    await accept(tutor, b.id).expect(409);
    expect((await pool.query('SELECT status, cancel_reason FROM bookings WHERE id = $1', [b.id])).rows[0]).toMatchObject({ status: 'cancelled', cancel_reason: 'expired' });
    await requestBooking(s2, tutor, start).expect(201); // lazily released on request
    // an unreleased expired hold is also released when another student asks for the slot
    const b3 = (await requestBooking(s1, tutor, futureStart(3, 20)).expect(201)).body;
    await pool.query(`UPDATE bookings SET expires_at = now() - interval '1 second' WHERE id = $1`, [b3.id]);
    await requestBooking(s2, tutor, futureStart(3, 20)).expect(201);
  });
});

describe('T-11 sandbox payment', () => {
  it('denies checkout before acceptance; confirms once; reveals meeting link only after payment', async () => {
    const tutor = await makeTutor();
    const student = await register('student');
    const b = (await requestBooking(student, tutor, futureStart(3, 11)).expect(201)).body;
    await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: b.id }).expect(409); // not accepted
    await accept(tutor, b.id).expect(201);
    const other = await register('student');
    await http().post('/payments/checkout').set(auth(other.token)).send({ bookingId: b.id }).expect(404);

    const co = (await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: b.id }).expect(201)).body;
    const co2 = (await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: b.id }).expect(201)).body;
    expect(co2.paymentId).toBe(co.paymentId); // idempotent checkout
    expect((await http().get(`/bookings/${b.id}`).set(auth(student.token))).body.meetingUrl).toBeNull();

    const ok = await http().post(`/payments/${co.paymentId}/sandbox-pay`).set(auth(student.token)).send({ outcome: 'success' }).expect(200);
    expect(ok.body.outcome).toBe('confirmed');
    const after = (await http().get(`/bookings/${b.id}`).set(auth(student.token))).body;
    expect(after.status).toBe('confirmed');
    expect(after.meetingUrl).toBe('https://meet.example.com/room-1');
    expect((await http().get(`/bookings/${b.id}`).set(auth(tutor.token))).body.status).toBe('confirmed');
    await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: b.id }).expect(409); // already confirmed
  });

  it('webhook: rejects bad/missing signature, deduplicates events, handles amount mismatch, failure and unknown payment', async () => {
    const { student, id } = await accepted(13);
    const co = (await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: id }).expect(201)).body;
    const ev = (over: object = {}) => ({ eventId: `evt_${newKey()}`, type: 'payment.succeeded', paymentId: co.paymentId, amount: co.amount, currency: co.currency, ...over });

    await postWebhook(ev(), 'wrong-secret').expect(401);
    await http().post('/payments/webhook').set('Content-Type', 'application/json').send(JSON.stringify(ev())).expect(401);
    expect((await pool.query('SELECT status FROM bookings WHERE id = $1', [id])).rows[0].status).toBe('pending');

    expect((await postWebhook(ev({ amount: 1 })).expect(200)).body.outcome).toBe('amount_mismatch');
    expect((await postWebhook(ev({ paymentId: '00000000-0000-4000-8000-000000000000' })).expect(200)).body.outcome).toBe('unknown_payment');
    expect((await pool.query('SELECT status FROM bookings WHERE id = $1', [id])).rows[0].status).toBe('pending');

    const good = ev();
    expect((await postWebhook(good).expect(200)).body.outcome).toBe('confirmed');
    expect((await postWebhook(good).expect(200)).body.outcome).toBe('duplicate');
    expect((await postWebhook(ev()).expect(200)).body.outcome).toBe('already_paid'); // different event id, same payment
    expect((await pool.query(`SELECT count(*) FROM payments WHERE booking_id = $1 AND status = 'success'`, [id])).rows[0].count).toBe('1');
    expect((await pool.query(`SELECT count(*) FROM notifications WHERE type = 'booking.confirmed' AND payload->>'bookingId' = $1`, [id])).rows[0].count).toBe('2');
  });

  it('a late payment never revives a cancelled booking and lands in reconciliation', async () => {
    const { student, id } = await accepted(14);
    const co = (await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: id }).expect(201)).body;
    await http().post(`/bookings/${id}/cancel`).set(auth(student.token)).send({ reason: 'oops' }).expect(201);
    const res = await postWebhook({ eventId: `evt_${newKey()}`, type: 'payment.succeeded', paymentId: co.paymentId, amount: co.amount, currency: co.currency }).expect(200);
    expect(res.body.outcome).toBe('late_payment');
    expect((await pool.query('SELECT status FROM bookings WHERE id = $1', [id])).rows[0].status).toBe('cancelled');
    expect((await pool.query('SELECT status FROM payments WHERE id = $1', [co.paymentId])).rows[0].status).toBe('refund_pending');
    expect((await pool.query('SELECT count(*) FROM reconciliation_items WHERE booking_id = $1', [id])).rows[0].count).toBe('1');
  });

  it('cancelling a confirmed booking moves the payment into the refund workflow', async () => {
    const { student, tutor, id } = await accepted(16);
    const co = (await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: id }).expect(201)).body;
    await http().post(`/payments/${co.paymentId}/sandbox-pay`).set(auth(student.token)).send({ outcome: 'success' }).expect(200);
    await http().post(`/bookings/${id}/cancel`).set(auth(tutor.token)).send({ reason: 'ill' }).expect(201);
    expect((await pool.query('SELECT status FROM payments WHERE id = $1', [co.paymentId])).rows[0].status).toBe('refund_pending');
  });
});

describe('T-12 / T-16 completion, reviews, payouts, T-15 notifications, T-14 messages', () => {
  async function paidBooking() {
    const { tutor, student, id } = await accepted(17);
    const co = (await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: id }).expect(201)).body;
    await http().post(`/payments/${co.paymentId}/sandbox-pay`).set(auth(student.token)).send({ outcome: 'success' }).expect(200);
    return { tutor, student, id };
  }
  const makePast = (id: string) => pool.query(`UPDATE bookings SET starts_at = now() - interval '3 hours', ends_at = now() - interval '2 hours' WHERE id = $1`, [id]);

  it('completes only after end time by owning tutor; one payout; one review; rating recalculated', async () => {
    const { tutor, student, id } = await paidBooking();
    await http().post(`/bookings/${id}/complete`).set(auth(tutor.token)).expect(409); // before end time
    await http().post(`/bookings/${id}/review`).set(auth(student.token)).send({ rating: 5, comment: 'Great' }).expect(409); // not completed
    await makePast(id);
    await http().post(`/bookings/${id}/complete`).set(auth(student.token)).expect(403);
    await http().post(`/bookings/${id}/complete`).set(auth(tutor.token)).expect(201);
    await http().post(`/bookings/${id}/complete`).set(auth(tutor.token)).expect(409); // repeat
    const payouts = (await http().get('/tutor/me/payouts').set(auth(tutor.token)).expect(200)).body;
    expect(payouts).toHaveLength(1);
    expect(payouts[0]).toMatchObject({ bookingId: id, status: 'pending', amount: 2000 });

    const foreign = await register('student');
    await http().post(`/bookings/${id}/review`).set(auth(foreign.token)).send({ rating: 1, comment: 'x' }).expect(404);
    await http().post(`/bookings/${id}/review`).set(auth(student.token)).send({ rating: 6, comment: 'x' }).expect(400);
    await http().post(`/bookings/${id}/review`).set(auth(student.token)).send({ rating: 4, comment: '' }).expect(400);
    await http().post(`/bookings/${id}/review`).set(auth(student.token)).send({ rating: 4, comment: 'a'.repeat(2001) }).expect(400);
    await http().post(`/bookings/${id}/review`).set(auth(student.token)).send({ rating: 4, comment: 'Good lesson' }).expect(201);
    await http().post(`/bookings/${id}/review`).set(auth(student.token)).send({ rating: 5, comment: 'Again' }).expect(409);
    const prof = (await http().get(`/tutors/${tutor.id}`)).body;
    expect(prof).toMatchObject({ rating: 4, reviewCount: 1 });
    expect(prof.reviews[0].comment).toBe('Good lesson');
  });

  it('an unpaid or cancelled booking has no payout; payout advances pending→processing→completed', async () => {
    const { tutor, student, id } = await accepted(18);
    await http().post(`/bookings/${id}/cancel`).set(auth(student.token)).send({ reason: 'no' }).expect(201);
    expect((await http().get('/tutor/me/payouts').set(auth(tutor.token))).body).toHaveLength(0);
    const paid = await paidBooking();
    await makePast(paid.id);
    await http().post(`/bookings/${paid.id}/complete`).set(auth(paid.tutor.token)).expect(201);
    const payout = (await http().get('/tutor/me/payouts').set(auth(paid.tutor.token))).body[0];
    const { makeAdmin } = await import('./helpers');
    const admin = await makeAdmin();
    await http().post(`/admin/payouts/${payout.id}/advance`).set(auth(paid.student.token)).expect(403);
    expect((await http().post(`/admin/payouts/${payout.id}/advance`).set(auth(admin.token)).expect(200)).body.status).toBe('processing');
    expect((await http().post(`/admin/payouts/${payout.id}/advance`).set(auth(admin.token)).expect(200)).body.status).toBe('completed');
    await http().post(`/admin/payouts/${payout.id}/advance`).set(auth(admin.token)).expect(409);
  });

  it('notifications are created once per event, read state is per owner (T-15); messages are participant-only (T-14)', async () => {
    const { tutor, student, id } = await paidBooking();
    const tn = (await http().get('/notifications').set(auth(tutor.token)).expect(200)).body;
    const types = tn.items.map((n: any) => n.type).sort();
    expect(types).toEqual(['booking.confirmed', 'booking.requested']);
    expect(tn.unread).toBe(2);
    const sn = (await http().get('/notifications').set(auth(student.token))).body;
    expect(sn.items.map((n: any) => n.type).sort()).toEqual(['booking.accepted', 'booking.confirmed']);
    await http().post(`/notifications/${sn.items[0].id}/read`).set(auth(tutor.token)).expect(404); // not theirs
    await http().post(`/notifications/${sn.items[0].id}/read`).set(auth(student.token)).expect(204);
    expect((await http().get('/notifications').set(auth(student.token))).body.unread).toBe(1);

    await http().post(`/bookings/${id}/messages`).set(auth(student.token)).send({ body: 'Hello!' }).expect(201);
    const stranger = await register('student');
    await http().get(`/bookings/${id}/messages`).set(auth(stranger.token)).expect(404);
    await http().post(`/bookings/${id}/messages`).set(auth(stranger.token)).send({ body: 'hi' }).expect(404);
    const seen = (await http().get(`/bookings/${id}/messages`).set(auth(tutor.token)).expect(200)).body;
    expect(seen).toMatchObject([{ body: 'Hello!', unread: true }]);
    expect((await http().get(`/bookings/${id}/messages`).set(auth(tutor.token))).body[0].unread).toBe(false);
  });
});
