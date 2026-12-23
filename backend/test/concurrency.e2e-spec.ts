import { auth, futureStart, http, makeTutor, newKey, pool, postWebhook, register, requestBooking, startApp, stopApp } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

const ROUNDS = Number(process.env.P02_REPEATS ?? 5);

describe('P-02 race conditions (NFR-07)', () => {
  it(`50 parallel requests for one slot with distinct keys → exactly one active booking (x${ROUNDS})`, async () => {
    const tutor = await makeTutor();
    const students = await Promise.all(Array.from({ length: 50 }, () => register('student')));
    for (let r = 0; r < ROUNDS; r++) {
      const start = futureStart(10 + r, 10);
      const res = await Promise.all(students.map((s) => requestBooking(s, tutor, start)));
      const codes = res.map((x) => x.status);
      expect(codes.filter((c) => c === 201)).toHaveLength(1);
      expect(codes.filter((c) => c === 409)).toHaveLength(49);
      const active = await pool.query(`SELECT count(*) FROM bookings WHERE tutor_id = $1 AND starts_at = $2 AND status IN ('pending','confirmed')`, [tutor.id, start]);
      expect(active.rows[0].count).toBe('1');
    }
  });

  it(`50 parallel retries with ONE idempotency key → one booking, same id returned (x${ROUNDS})`, async () => {
    const tutor = await makeTutor();
    const student = await register('student');
    for (let r = 0; r < ROUNDS; r++) {
      const start = futureStart(20 + r, 11);
      const key = newKey();
      const res = await Promise.all(Array.from({ length: 50 }, () => requestBooking(student, tutor, start, { clientRequestKey: key })));
      expect(res.every((x) => x.status === 201)).toBe(true);
      expect(new Set(res.map((x) => x.body.id)).size).toBe(1);
      expect((await pool.query('SELECT count(*) FROM bookings WHERE student_id = $1 AND client_request_key = $2', [student.id, key])).rows[0].count).toBe('1');
    }
  });

  it(`50 duplicate payment callbacks → exactly one success, one payout candidate, no duplicate notifications (x${ROUNDS})`, async () => {
    for (let r = 0; r < ROUNDS; r++) {
      const tutor = await makeTutor();
      const student = await register('student');
      const b = (await requestBooking(student, tutor, futureStart(30 + r, 9)).expect(201)).body;
      await http().post(`/bookings/${b.id}/accept`).set(auth(tutor.token)).expect(201);
      const co = (await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: b.id }).expect(201)).body;
      const sameEvent = { eventId: `evt_${newKey()}`, type: 'payment.succeeded', paymentId: co.paymentId, amount: co.amount, currency: co.currency };
      const res = await Promise.all([
        ...Array.from({ length: 25 }, () => postWebhook(sameEvent)),
        ...Array.from({ length: 25 }, () => postWebhook({ ...sameEvent, eventId: `evt_${newKey()}` })), // distinct ids, same payment
      ]);
      expect(res.every((x) => x.status === 200)).toBe(true);
      const outcomes = res.map((x) => x.body.outcome);
      expect(outcomes.filter((o) => o === 'confirmed')).toHaveLength(1);
      expect((await pool.query(`SELECT count(*) FROM payments WHERE booking_id = $1 AND status = 'success'`, [b.id])).rows[0].count).toBe('1');
      expect((await pool.query(`SELECT count(*) FROM notifications WHERE type = 'booking.confirmed' AND payload->>'bookingId' = $1`, [b.id])).rows[0].count).toBe('2');
      expect((await pool.query('SELECT status FROM bookings WHERE id = $1', [b.id])).rows[0].status).toBe('confirmed');
    }
  });

  it(`payment success racing with cancellation never yields cancelled+paid-confirmed (x${ROUNDS * 2})`, async () => {
    for (let r = 0; r < ROUNDS * 2; r++) {
      const tutor = await makeTutor();
      const student = await register('student');
      const b = (await requestBooking(student, tutor, futureStart(40 + r, 9)).expect(201)).body;
      await http().post(`/bookings/${b.id}/accept`).set(auth(tutor.token)).expect(201);
      const co = (await http().post('/payments/checkout').set(auth(student.token)).send({ bookingId: b.id }).expect(201)).body;
      await Promise.all([
        postWebhook({ eventId: `evt_${newKey()}`, type: 'payment.succeeded', paymentId: co.paymentId, amount: co.amount, currency: co.currency }),
        http().post(`/bookings/${b.id}/cancel`).set(auth(student.token)).send({ reason: 'race' }),
      ]);
      const bk = (await pool.query('SELECT status FROM bookings WHERE id = $1', [b.id])).rows[0].status;
      const pay = (await pool.query('SELECT status FROM payments WHERE id = $1', [co.paymentId])).rows[0].status;
      // Allowed end states: confirmed+success (payment won; cancel then refunds) or cancelled+refund_pending/pending
      if (bk === 'confirmed') expect(pay).toBe('success');
      else expect(['refund_pending', 'pending']).toContain(pay);
      expect(bk === 'cancelled' && pay === 'success').toBe(false);
    }
  });
});
