import { auth, http, makeAdmin, makeTutor, pool, register, startApp, stopApp } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

describe('T-01 registration', () => {
  it('creates student and tutor, rejects duplicate email and public admin registration; never returns password', async () => {
    const email = `dup${Date.now()}@test.kz`;
    const body = { email, password: 'Password123!', fullName: 'Dup User', role: 'student' };
    const r = await http().post('/auth/register').send(body).expect(201);
    expect(r.body).toMatchObject({ email, role: 'student' });
    expect(JSON.stringify(r.body)).not.toMatch(/password|hash/i);
    await http().post('/auth/register').send({ ...body, email: email.toUpperCase() }).expect(409); // case-insensitive
    await http().post('/auth/register').send({ ...body, email: `t${email}`, role: 'tutor' }).expect(201);
    await http().post('/auth/register').send({ ...body, email: `a${email}`, role: 'admin' }).expect(400);
    await http().post('/auth/register').send({ ...body, email: `s${email}`, password: 'short' }).expect(400);
  });
});

describe('T-02 login / refresh / logout, S-01 password storage', () => {
  it('rejects invalid credentials; rotates and revokes refresh tokens', async () => {
    const u = await register('student');
    await http().post('/auth/login').send({ email: u.email, password: 'WrongPassword1' }).expect(401);
    await http().post('/auth/login').send({ email: 'nobody@test.kz', password: 'WrongPassword1' }).expect(401);
    await http().get('/auth/me').expect(401);
    await http().get('/auth/me').set(auth('garbage')).expect(401);
    await http().get('/auth/me').set(auth(u.token)).expect(200);

    const r1 = await http().post('/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
    await http().post('/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401); // rotated token is revoked
    await http().post('/auth/logout').send({ refreshToken: r1.body.refreshToken }).expect(204);
    await http().post('/auth/refresh').send({ refreshToken: r1.body.refreshToken }).expect(401);
  });

  it('stores only bcrypt hashes and a hash of refresh tokens (S-01)', async () => {
    const u = await register('student');
    const row = (await pool.query('SELECT password_hash FROM users WHERE id = $1', [u.id])).rows[0];
    expect(row.password_hash).toMatch(/^\$2[aby]\$/);
    expect(row.password_hash).not.toContain(u.password);
    const sess = await pool.query('SELECT token_hash FROM refresh_sessions WHERE user_id = $1', [u.id]);
    expect(sess.rows.every((s) => s.token_hash !== u.refreshToken)).toBe(true);
  });
});

describe('T-03 RBAC and ownership', () => {
  it('student gets 403 on admin and tutor endpoints; tutor cannot create bookings', async () => {
    const s = await register('student');
    await http().get('/admin/users').set(auth(s.token)).expect(403);
    await http().put('/tutor/me/profile').set(auth(s.token)).send({}).expect(403);
    const t = await makeTutor();
    await http().post('/bookings').set(auth(t.token)).send({}).expect(403);
    await http().get('/admin/users').expect(401);
  });
});

describe('T-17 deactivation', () => {
  it('deactivated user cannot log in, refresh or use a still-valid access token; action audited', async () => {
    const admin = await makeAdmin();
    const u = await register('student');
    await http().post(`/admin/users/${u.id}/deactivate`).set(auth(admin.token)).expect(200);
    await http().get('/auth/me').set(auth(u.token)).expect(401);
    await http().post('/auth/login').send({ email: u.email, password: u.password }).expect(401);
    await http().post('/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    const log = await http().get('/admin/audit-log').set(auth(admin.token)).expect(200);
    expect(log.body.some((l: any) => l.action === 'user.deactivate' && l.targetId === u.id)).toBe(true);
    await http().post(`/admin/users/${u.id}/activate`).set(auth(admin.token)).expect(200);
    await http().post('/auth/login').send({ email: u.email, password: u.password }).expect(200);
    await http().post(`/admin/users/${admin.id}/deactivate`).set(auth(admin.token)).expect(400);
  });
});

describe('S-02 input validation and error hygiene', () => {
  it('rejects unknown fields and malformed UUIDs; SQL-ish input is inert; no DB internals in errors', async () => {
    await http().post('/auth/register').send({ email: 'x@test.kz', password: 'Password123!', fullName: 'Xx', role: 'student', isAdmin: true }).expect(400);
    await http().get('/tutors/not-a-uuid').expect(400);
    const res = await http().get('/tutors').query({ subject: "math'; DROP TABLE users;--" }).expect(200);
    expect(res.body.items).toEqual([]);
    expect((await pool.query('SELECT count(*) FROM users')).rows[0].count).toBeDefined();
    const bad = await http().post('/auth/login').set('Content-Type', 'application/json').send('{"email": ').expect(400);
    expect(JSON.stringify(bad.body)).not.toMatch(/syntax|postgres|pg_|stack/i);
    const res2 = await http().get('/tutors').query({ minPrice: 'abc' }).expect(400);
    expect(JSON.stringify(res2.body)).not.toMatch(/postgres|relation/i);
  });
});
