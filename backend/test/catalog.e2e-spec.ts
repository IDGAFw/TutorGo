import { auth, futureStart, http, makeTutor, pool, register, requestBooking, startApp, stopApp } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

describe('T-04 tutor profile', () => {
  it('validates, persists, publishes own profile and hides the meeting link; forbids foreign edits', async () => {
    const t = await register('tutor');
    await http().get('/tutor/me/profile').set(auth(t.token)).expect(404);
    await http().put('/tutor/me/profile').set(auth(t.token)).send({ bio: 'short' }).expect(400);
    const body = { bio: 'A sufficiently long bio for the profile.', education: 'KBTU', experienceYears: 3, hourlyRate: 2500, formats: ['online'], meetingUrl: 'https://meet.example.com/a' };
    await http().put('/tutor/me/profile').set(auth(t.token)).send({ ...body, meetingUrl: 'http://insecure.example.com' }).expect(400);
    await http().put('/tutor/me/profile').set(auth(t.token)).send({ ...body, timezone: 'Mars/Base' }).expect(400);
    await http().put('/tutor/me/profile').set(auth(t.token)).send(body).expect(200);
    const pub = await http().get(`/tutors/${t.id}`).expect(200);
    expect(pub.body).toMatchObject({ education: 'KBTU', hourlyRate: 2500, isVerified: false });
    expect(JSON.stringify(pub.body)).not.toContain('meet.example.com');
    const other = await register('tutor');
    // "another tutor cannot edit it": the API only exposes /tutor/me, so other's edit touches only their own record
    await http().put('/tutor/me/profile').set(auth(other.token)).send({ ...body, hourlyRate: 1 }).expect(200);
    expect((await http().get(`/tutors/${t.id}`)).body.hourlyRate).toBe(2500);
  });
});

describe('T-05 / T-07 subjects and search', () => {
  it('shows tutors per subject, applies all filters together, paginates deterministically, empty result', async () => {
    const cheap = await makeTutor({ rate: 1000, formats: ['online'] });
    const pricey = await makeTutor({ rate: 5000, formats: ['online', 'offline'] });
    await pool.query('UPDATE tutor_profiles SET rating_avg = 4.9, rating_count = 10, is_verified = true WHERE user_id = $1', [pricey.id]);
    await pool.query('UPDATE tutor_profiles SET rating_avg = 3.0, rating_count = 2 WHERE user_id = $1', [cheap.id]);

    const bySubject = await http().get('/tutors').query({ subject: 'math', pageSize: 50 }).expect(200);
    const ids = bySubject.body.items.map((i: any) => i.id);
    expect(ids).toEqual(expect.arrayContaining([cheap.id, pricey.id]));
    expect((await http().get('/tutors').query({ subject: 'physics' })).body.items.map((i: any) => i.id)).not.toContain(cheap.id);
    expect(bySubject.body.items.find((i: any) => i.id === cheap.id).price).toBe(1000); // price of the selected subject

    const combined = await http().get('/tutors').query({ subject: 'math', minPrice: 3000, maxPrice: 6000, minRating: 4, format: 'offline', verifiedOnly: 'true', pageSize: 50 }).expect(200);
    expect(combined.body.items.map((i: any) => i.id)).toEqual([pricey.id]);
    for (const i of combined.body.items) {
      expect(i.price).toBeGreaterThanOrEqual(3000);
      expect(i.rating).toBeGreaterThanOrEqual(4);
      expect(i.formats).toContain('offline');
    }
    const none = await http().get('/tutors').query({ subject: 'math', minPrice: 9_000_000 }).expect(200);
    expect(none.body).toMatchObject({ items: [], total: 0 });

    const p1 = await http().get('/tutors').query({ page: 1, pageSize: 1 }).expect(200);
    const p1b = await http().get('/tutors').query({ page: 1, pageSize: 1 }).expect(200);
    expect(p1.body.items[0].id).toBe(p1b.body.items[0].id);
    const p2 = await http().get('/tutors').query({ page: 2, pageSize: 1 }).expect(200);
    expect(p2.body.items[0].id).not.toBe(p1.body.items[0].id);
  });

  it('replaces subject lists and rejects unknown subjects', async () => {
    const t = await makeTutor();
    const subs = (await http().get('/subjects')).body;
    const eng = subs.find((s: any) => s.slug === 'english');
    await http().put('/tutor/me/subjects').set(auth(t.token)).send({ subjects: [{ subjectId: 99999, level: 'x', price: 100 }] }).expect(400);
    await http().put('/tutor/me/subjects').set(auth(t.token)).send({ subjects: [
      { subjectId: eng.id, level: 'IELTS', price: 3000 }, { subjectId: eng.id, level: 'Start', price: 2000 }] }).expect(200);
    expect((await http().get('/tutors').query({ subject: 'english', pageSize: 50 })).body.items.map((i: any) => i.id)).toContain(t.id);
    await http().put('/tutor/me/subjects').set(auth(t.token)).send({ subjects: [{ subjectId: eng.id, level: 'IELTS', price: 3000 }] }).expect(200);
    const it = (await http().get('/tutors').query({ subject: 'english', pageSize: 50 })).body.items.find((i: any) => i.id === t.id);
    expect(it.subjects).toHaveLength(1);
  });
});

describe('T-08 availability and time off', () => {
  it('returns only free, in-window slots; excludes time off and bookings; availableOn filter is exact', async () => {
    const t = await register('tutor');
    await http().put('/tutor/me/profile').set(auth(t.token)).send({
      bio: 'A sufficiently long bio for the profile.', education: 'KBTU', experienceYears: 3, hourlyRate: 2000, formats: ['online'] }).expect(200);
    // Every day 10:00–13:00 Almaty (= 05:00–08:00 UTC)
    await http().put('/tutor/me/availability').set(auth(t.token)).send({ windows: [1,2,3,4,5,6,7].map((weekday) => ({ weekday, start: '10:00', end: '13:00' })) }).expect(200);
    await http().put('/tutor/me/availability').set(auth(t.token)).send({ windows: [{ weekday: 1, start: '10:00', end: '12:00' }, { weekday: 1, start: '11:00', end: '13:00' }] }).expect(400);
    await http().put('/tutor/me/availability').set(auth(t.token)).send({ windows: [1,2,3,4,5,6,7].map((weekday) => ({ weekday, start: '10:00', end: '13:00' })) }).expect(200);

    const day = futureStart(5, 0);
    const from = new Date(day.getTime() - 5 * 3600_000).toISOString(); // local midnight
    const to = new Date(day.getTime() + 19 * 3600_000).toISOString();
    let slots = (await http().get(`/tutors/${t.id}/slots`).query({ from, to }).expect(200)).body;
    expect(slots.map((s: any) => s.startsAt)).toEqual([5, 6, 7].map((h) => new Date(day.getTime() + h * 3600_000).toISOString()));
    expect(slots[0].localStart.endsWith('T10:00')).toBe(true);

    const off = await http().post('/tutor/me/time-off').set(auth(t.token)).send({
      startsAt: new Date(day.getTime() + 6 * 3600_000).toISOString(), endsAt: new Date(day.getTime() + 7 * 3600_000).toISOString(), reason: 'day off' }).expect(201);
    slots = (await http().get(`/tutors/${t.id}/slots`).query({ from, to })).body;
    expect(slots).toHaveLength(2);
    const sub = (await http().get('/subjects')).body[0];
    await http().put('/tutor/me/subjects').set(auth(t.token)).send({ subjects: [{ subjectId: sub.id, level: 'A', price: 2000 }] }).expect(200);
    const st = await register('student');
    const booking = await requestBooking(st, { id: t.id, subjectId: sub.id }, new Date(day.getTime() + 5 * 3600_000));
    expect(booking.status).toBe(201);
    slots = (await http().get(`/tutors/${t.id}/slots`).query({ from, to })).body;
    expect(slots.map((s: any) => s.startsAt)).toEqual([new Date(day.getTime() + 7 * 3600_000).toISOString()]);

    const iso = new Date(day.getTime() + 6 * 3600_000).toISOString().slice(0, 10);
    const avail = await http().get('/tutors').query({ availableOn: iso, subject: sub.slug, pageSize: 50 }).expect(200);
    expect(avail.body.items.map((i: any) => i.id)).toContain(t.id);
    await http().delete(`/tutor/me/time-off/${off.body.id}`).set(auth(t.token)).expect(204);
  });
});

describe('T-13 favorites', () => {
  it('is idempotent, persistent and private to the student', async () => {
    const t = await makeTutor();
    const a = await register('student');
    const b = await register('student');
    await http().put(`/favorites/${t.id}`).set(auth(a.token)).expect(204);
    await http().put(`/favorites/${t.id}`).set(auth(a.token)).expect(204);
    expect((await http().get('/favorites').set(auth(a.token))).body).toHaveLength(1);
    expect((await http().get('/favorites').set(auth(b.token))).body).toHaveLength(0);
    await http().put(`/favorites/00000000-0000-4000-8000-000000000000`).set(auth(a.token)).expect(404);
    await http().delete(`/favorites/${t.id}`).set(auth(a.token)).expect(204);
    expect((await http().get('/favorites').set(auth(a.token))).body).toHaveLength(0);
  });
});
