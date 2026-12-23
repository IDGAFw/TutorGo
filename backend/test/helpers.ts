import { INestApplication } from '@nestjs/common';
import { Pool } from 'pg';
import request from 'supertest';
import { sign } from '../src/payments/signature';

jest.setTimeout(180_000);
export const SECRET = 'test-webhook-secret';
let app: INestApplication;
let baseUrl: string;
export let pool: Pool;

/** Boots an isolated PostgreSQL (embedded, or TEST_DATABASE_URL) and the Nest app. */
export async function startApp(): Promise<INestApplication> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL missing: run via `npm run test:e2e` (jest globalSetup starts embedded PostgreSQL)');
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: url, JWT_ACCESS_SECRET: 'test-access-secret-test-access-secret',
    PAYMENT_WEBHOOK_SECRET: SECRET, PAYMENT_SANDBOX_ENABLED: 'true', BCRYPT_ROUNDS: '4',
    UPLOAD_DIR: `/tmp/tutorgo-docs-${process.pid}`, AUTH_THROTTLE_LIMIT: '100000', THROTTLE_LIMIT: '100000',
    DB_POOL_MAX: '60',
  });
  pool = new Pool({ connectionString: url });
  const { runMigrations } = await import('../src/db/migrate');
  await runMigrations(pool);
  const { createApp } = await import('../src/bootstrap');
  app = await createApp();
  await app.listen(0, '127.0.0.1'); // real listening socket: safe for 50 parallel requests
  baseUrl = await app.getUrl();
  return app;
}

export async function stopApp() {
  await app?.close();
  await pool?.end();
}

export const http = () => request(baseUrl);

let n = 0;
export async function register(role: 'student' | 'tutor', name = 'Test User') {
  const email = `u${Date.now()}_${++n}@test.kz`;
  const password = 'Password123!';
  const reg = await http().post('/auth/register').send({ email, password, fullName: name, role }).expect(201);
  const login = await http().post('/auth/login').send({ email, password }).expect(200);
  return { id: reg.body.id as string, email, password, token: login.body.accessToken as string, refreshToken: login.body.refreshToken as string };
}

export async function makeAdmin() {
  const a = await register('student', 'Admin Test');
  await pool.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [a.id]);
  const login = await http().post('/auth/login').send({ email: a.email, password: a.password }).expect(200);
  return { ...a, token: login.body.accessToken as string };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** A tutor with profile, one subject and availability every day 00:00-24:00 (tutor TZ Asia/Almaty). */
export async function makeTutor(opts: { rate?: number; formats?: string[] } = {}) {
  const t = await register('tutor', 'Tutor Test');
  await http().put('/tutor/me/profile').set(auth(t.token)).send({
    bio: 'Experienced tutor with a long enough biography.', education: 'KazNU', experienceYears: 5,
    hourlyRate: opts.rate ?? 2000, formats: opts.formats ?? ['online', 'offline'], meetingUrl: 'https://meet.example.com/room-1',
  }).expect(200);
  const subj = (await http().get('/subjects')).body.find((s: any) => s.slug === 'math');
  await http().put('/tutor/me/subjects').set(auth(t.token)).send({ subjects: [{ subjectId: subj.id, level: 'ЕНТ', price: opts.rate ?? 2000 }] }).expect(200);
  await http().put('/tutor/me/availability').set(auth(t.token)).send({
    windows: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start: '00:00', end: '24:00' })),
  }).expect(200);
  return { ...t, subjectId: subj.id as number };
}

/** A start time `daysAhead` days from now, aligned to the full hour. */
export function futureStart(daysAhead = 3, hour = 12) {
  const d = new Date(Date.now() + daysAhead * 86400_000);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
}

let k = 0;
export const newKey = () => `test-key-${Date.now()}-${++k}`;

export function requestBooking(student: { token: string }, tutor: { id: string; subjectId: number }, start: Date, extra: object = {}) {
  return http().post('/bookings').set(auth(student.token)).send({
    tutorId: tutor.id, subjectId: tutor.subjectId, startsAt: start.toISOString(), format: 'online', clientRequestKey: newKey(), ...extra,
  });
}

export function signedEvent(event: object, secret = SECRET) {
  const raw = JSON.stringify(event);
  return { raw, signature: sign(raw, secret) };
}

export const postWebhook = (event: object, secret = SECRET) => {
  const { raw, signature } = signedEvent(event, secret);
  return http().post('/payments/webhook').set('Content-Type', 'application/json').set('X-Signature', signature).send(raw);
};
