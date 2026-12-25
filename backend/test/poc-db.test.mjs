import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import pg from 'pg';

const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://tutorgo:tutorgo@localhost:5434/tutorgo';

const EXPECTED_TABLES = [
  'users', 'refresh_sessions', 'tutor_profiles', 'subjects', 'tutor_subjects', 'tutor_documents',
  'tutor_availability', 'tutor_time_off', 'bookings', 'payments', 'payment_events', 'reconciliation_items',
  'payouts', 'reviews', 'favorites', 'notifications', 'messages', 'audit_log',
];

let client;
let seq = 0;
const uid = () => `${Date.now()}${++seq}`;

/** Runs a statement that must fail; rolls back to a savepoint so the surrounding transaction stays usable. */
async function expectDbError(code, sql, params = []) {
  await client.query('SAVEPOINT attempt');
  await assert.rejects(client.query(sql, params), (err) => {
    assert.equal(err.code, code, `expected SQLSTATE ${code}, got ${err.code}: ${err.message}`);
    return true;
  });
  await client.query('ROLLBACK TO SAVEPOINT attempt');
}

async function createUser(role) {
  const { rows } = await client.query(
    `INSERT INTO users (email, password_hash, role, full_name) VALUES ($1, 'not-a-real-hash', $2, 'POC User') RETURNING id`,
    [`poc_${role}_${uid()}@example.test`, role],
  );
  return rows[0].id;
}

async function createTutor() {
  const id = await createUser('tutor');
  await client.query(
    `INSERT INTO tutor_profiles (user_id, bio, education, experience_years, hourly_rate)
     VALUES ($1, 'Proof of concept tutor profile', 'Test University', 3, 2000)`,
    [id],
  );
  return id;
}

const insertBooking = (studentId, tutorId, subjectId, startsAt, endsAt, key, status = 'pending') =>
  client.query(
    `INSERT INTO bookings (student_id, tutor_id, subject_id, starts_at, ends_at, duration_minutes, format, price_amount,
                           status, client_request_key, cancel_reason)
     VALUES ($1, $2, $3, $4, $5, 60, 'online', 2000, $6::booking_status, $7, $8)
     RETURNING id`,
    [studentId, tutorId, subjectId, startsAt, endsAt, status, key, status === 'cancelled' ? 'test' : null],
  );

describe('PostgreSQL configuration (DIP-5)', () => {
  let student;
  let tutor;
  let subjectId;

  before(async () => {
    client = new pg.Client({ connectionString: DATABASE_URL });
    try {
      await client.connect();
    } catch (err) {
      throw new Error(
        `Cannot connect to ${DATABASE_URL.replace(/:[^:@/]*@/, ':***@')} (${err.code ?? err.message}). ` +
          'Is the database running and is DATABASE_URL correct?',
      );
    }
    await client.query('BEGIN');
    student = await createUser('student');
    tutor = await createTutor();
    subjectId = (await client.query(`SELECT id FROM subjects WHERE slug = 'math'`)).rows[0]?.id;
    assert.ok(subjectId, 'reference data missing: run `npm run migrate`');
  });

  // each test runs in its own savepoint, so one failure cannot poison the following tests
  beforeEach(() => client.query('SAVEPOINT test_case'));
  afterEach(() => client.query('ROLLBACK TO SAVEPOINT test_case'));

  after(async () => {
    if (!client) return;
    await client.query('ROLLBACK').catch(() => undefined);
    await client.end();
  });

  it('has the migration recorded as applied', async () => {
    const { rows } = await client.query(`SELECT name FROM schema_migrations WHERE name = '001_init.sql'`);
    assert.equal(rows.length, 1);
  });

  it('has all expected tables', async () => {
    const { rows } = await client.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`,
    );
    const present = new Set(rows.map((r) => r.table_name));
    const missing = EXPECTED_TABLES.filter((t) => !present.has(t));
    assert.deepEqual(missing, [], `missing tables: ${missing.join(', ')}`);
  });

  it('has the btree_gist extension needed for the overlap constraint', async () => {
    const { rowCount } = await client.query(`SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'`);
    assert.equal(rowCount, 1);
  });

  it('has reference data (subjects)', async () => {
    const { rows } = await client.query('SELECT count(*)::int AS n FROM subjects');
    assert.ok(rows[0].n >= 5, `expected seeded subjects, found ${rows[0].n}`);
  });

  it('treats e-mail as unique regardless of letter case', async () => {
    const email = `case_${uid()}@example.test`;
    await client.query(`INSERT INTO users (email, password_hash, role, full_name) VALUES ($1, 'x', 'student', 'A B')`, [email]);
    await expectDbError('23505', `INSERT INTO users (email, password_hash, role, full_name) VALUES ($1, 'x', 'student', 'A B')`, [
      email.toUpperCase(),
    ]);
  });

  it('rejects overlapping active bookings for one tutor, allows adjacent ones', async () => {
    const t0 = '2031-03-10T10:00:00Z';
    const t1 = '2031-03-10T11:00:00Z';
    const t2 = '2031-03-10T12:00:00Z';
    await insertBooking(student, tutor, subjectId, t0, t1, `first-${uid()}`);

    // overlap: second booking starts in the middle of the first
    await expectDbError(
      '23P01',
      `INSERT INTO bookings (student_id, tutor_id, subject_id, starts_at, ends_at, duration_minutes, format, price_amount, client_request_key)
       VALUES ($1, $2, $3, '2031-03-10T10:30:00Z', '2031-03-10T11:30:00Z', 60, 'online', 2000, $4)`,
      [student, tutor, subjectId, `overlap-${uid()}`],
    );

    // adjacent (half-open ranges): 11:00–12:00 right after 10:00–11:00 is fine
    await insertBooking(student, tutor, subjectId, t1, t2, `adjacent-${uid()}`);
  });

  it('does not let cancelled bookings block a slot', async () => {
    const s = '2031-03-11T10:00:00Z';
    const e = '2031-03-11T11:00:00Z';
    await insertBooking(student, tutor, subjectId, s, e, `cancelled-${uid()}`, 'cancelled');
    await insertBooking(student, tutor, subjectId, s, e, `reuse-${uid()}`); // same slot, now free
  });

  it('allows the same slot for different tutors', async () => {
    const other = await createTutor();
    const s = '2031-03-12T10:00:00Z';
    const e = '2031-03-12T11:00:00Z';
    await insertBooking(student, tutor, subjectId, s, e, `a-${uid()}`);
    await insertBooking(student, other, subjectId, s, e, `b-${uid()}`);
  });

  it('makes a retried request idempotent through the unique request key', async () => {
    const key = `idem-${uid()}`;
    await insertBooking(student, tutor, subjectId, '2031-03-13T10:00:00Z', '2031-03-13T11:00:00Z', key);
    await expectDbError(
      '23505',
      `INSERT INTO bookings (student_id, tutor_id, subject_id, starts_at, ends_at, duration_minutes, format, price_amount, client_request_key)
       VALUES ($1, $2, $3, '2031-03-14T10:00:00Z', '2031-03-14T11:00:00Z', 60, 'online', 2000, $4)`,
      [student, tutor, subjectId, key],
    );
  });

  it('allows only one successful payment per booking', async () => {
    const { rows } = await insertBooking(student, tutor, subjectId, '2031-03-15T10:00:00Z', '2031-03-15T11:00:00Z', `pay-${uid()}`);
    const bookingId = rows[0].id;
    const pay = (status) =>
      client.query(`INSERT INTO payments (booking_id, amount, currency, status) VALUES ($1, 2000, 'KZT', $2)`, [bookingId, status]);
    await pay('success');
    await pay('failed'); // other states are unrestricted
    await expectDbError('23505', `INSERT INTO payments (booking_id, amount, currency, status) VALUES ($1, 2000, 'KZT', 'success')`, [bookingId]);
  });

  it('deduplicates provider events by event id', async () => {
    const eventId = `evt_${uid()}`;
    const sql = `INSERT INTO payment_events (provider_event_id, event_type, outcome, payload) VALUES ($1, 'payment.succeeded', 'x', '{}')`;
    await client.query(sql, [eventId]);
    await expectDbError('23505', sql, [eventId]);
  });

  it('refuses invalid data through CHECK constraints', async () => {
    // a lesson must end after it starts
    await expectDbError(
      '23514',
      `INSERT INTO bookings (student_id, tutor_id, subject_id, starts_at, ends_at, duration_minutes, format, price_amount, client_request_key)
       VALUES ($1, $2, $3, '2031-03-16T11:00:00Z', '2031-03-16T10:00:00Z', 60, 'online', 2000, $4)`,
      [student, tutor, subjectId, `neg-${uid()}`],
    );
    // a rejected document must carry a reason
    await expectDbError(
      '23514',
      `INSERT INTO tutor_documents (tutor_id, object_key, original_name, mime_type, size_bytes, status)
       VALUES ($1, 'k', 'd.pdf', 'application/pdf', 10, 'rejected')`,
      [tutor],
    );
  });
});
