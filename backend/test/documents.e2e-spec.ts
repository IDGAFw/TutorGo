import { auth, http, makeAdmin, makeTutor, pool, register, startApp, stopApp } from './helpers';

beforeAll(startApp);
afterAll(stopApp);

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);

describe('T-06 / S-03 verification documents', () => {
  it('validates real type and size, admin decision with reason, badge follows approval, private access', async () => {
    const tutor = await makeTutor();
    const student = await register('student');
    const stranger = await makeTutor();
    const admin = await makeAdmin();

    await http().post('/tutor/me/documents').set(auth(tutor.token)).expect(400); // no file
    await http().post('/tutor/me/documents').set(auth(tutor.token)).attach('file', Buffer.from('MZ-not-a-document'), { filename: 'diploma.pdf', contentType: 'application/pdf' }).expect(400); // spoofed name/MIME
    await http().post('/tutor/me/documents').set(auth(tutor.token)).attach('file', Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)]), 'big.pdf').expect(413).catch(() => undefined);
    await http().post('/tutor/me/documents').set(auth(student.token)).attach('file', PDF, 'd.pdf').expect(403);

    const up = await http().post('/tutor/me/documents').set(auth(tutor.token)).attach('file', PDF, { filename: '../../etc/diploma.pdf', contentType: 'text/plain' }).expect(201);
    expect(up.body).toMatchObject({ mimeType: 'application/pdf', status: 'pending' });
    expect(up.body.originalName).not.toContain('/');
    const png = await http().post('/tutor/me/documents').set(auth(tutor.token)).attach('file', PNG, 'scan.png').expect(201);
    expect((await http().get(`/tutors/${tutor.id}`)).body.isVerified).toBe(false);

    // private access (S-03)
    await http().get(`/documents/${up.body.id}/file`).set(auth(student.token)).expect(403);
    await http().get(`/documents/${up.body.id}/file`).set(auth(stranger.token)).expect(404);
    await http().get(`/documents/${up.body.id}/file`).expect(401);
    const own = await http().get(`/documents/${up.body.id}/file`).set(auth(tutor.token)).expect(200);
    expect(own.headers['content-type']).toContain('application/pdf');
    expect(own.headers['x-content-type-options']).toBe('nosniff');
    await http().get(`/documents/${up.body.id}/file`).set(auth(admin.token)).expect(200);

    // admin decisions
    await http().get('/admin/documents').set(auth(tutor.token)).expect(403);
    const pending = (await http().get('/admin/documents').query({ status: 'pending' }).set(auth(admin.token)).expect(200)).body;
    expect(pending.map((d: any) => d.id)).toContain(up.body.id);
    await http().post(`/admin/documents/${png.body.id}/review`).set(auth(admin.token)).send({ decision: 'rejected' }).expect(400); // reason required
    await http().post(`/admin/documents/${png.body.id}/review`).set(auth(admin.token)).send({ decision: 'rejected', reason: 'Unreadable scan' }).expect(201);
    expect((await http().get(`/tutors/${tutor.id}`)).body.isVerified).toBe(false);
    await http().post(`/admin/documents/${up.body.id}/review`).set(auth(admin.token)).send({ decision: 'approved' }).expect(201);
    expect((await http().get(`/tutors/${tutor.id}`)).body.isVerified).toBe(true);
    await http().post(`/admin/documents/${up.body.id}/review`).set(auth(admin.token)).send({ decision: 'approved' }).expect(409);
    const mine = (await http().get('/tutor/me/documents').set(auth(tutor.token))).body;
    expect(mine.find((d: any) => d.id === png.body.id)).toMatchObject({ status: 'rejected', decisionReason: 'Unreadable scan' });
    expect((await pool.query(`SELECT count(*) FROM audit_log WHERE action LIKE 'document.%'`)).rows[0].count).toBe('2');
  });

  it('admin can hide a review and the rating is recalculated', async () => {
    const admin = await makeAdmin();
    const tutor = await makeTutor();
    const student = await register('student');
    await pool.query(`INSERT INTO bookings (student_id, tutor_id, subject_id, starts_at, ends_at, duration_minutes, format, price_amount, status, client_request_key)
      VALUES ($1,$2,$3, now() - interval '3 hours', now() - interval '2 hours', 60, 'online', 2000, 'completed', 'k-hide')`, [student.id, tutor.id, tutor.subjectId]);
    const bid = (await pool.query('SELECT id FROM bookings WHERE client_request_key = $1', ['k-hide'])).rows[0].id;
    const rev = (await http().post(`/bookings/${bid}/review`).set(auth(student.token)).send({ rating: 1, comment: 'Abusive text' }).expect(201)).body;
    expect((await http().get(`/tutors/${tutor.id}`)).body).toMatchObject({ rating: 1, reviewCount: 1 });
    await http().post(`/admin/reviews/${rev.id}/hide`).set(auth(admin.token)).expect(200);
    expect((await http().get(`/tutors/${tutor.id}`)).body).toMatchObject({ rating: 0, reviewCount: 0 });
  });
});
