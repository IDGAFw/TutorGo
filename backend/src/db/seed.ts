import * as bcrypt from 'bcryptjs';
import { Pool } from 'pg';

export const DEMO_PASSWORD = 'Demo12345!';

/** Demo data for development/demonstration. Passwords are for local use only. */
export async function seedDemo(pool: Pool) {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users = [
    ['admin@tutorgo.kz', 'admin', 'Администратор TutorGo'],
    ['student@tutorgo.kz', 'student', 'Айгерим Студентова'],
    ['anna@tutorgo.kz', 'tutor', 'Анна Смирнова'],
    ['mikhail@tutorgo.kz', 'tutor', 'Михаил Волков'],
    ['dana@tutorgo.kz', 'tutor', 'Дана Сериккызы'],
  ];
  for (const [email, role, name] of users) {
    await pool.query(
      `INSERT INTO users (email, password_hash, role, full_name) VALUES ($1,$2,$3,$4) ON CONFLICT (lower(email)) DO NOTHING`,
      [email, hash, role, name],
    );
  }
  const tutors: Array<[string, string, number, number, string[], Array<[string, string, number]>]> = [
    ['anna@tutorgo.kz', 'Готовлю к ЕНТ и школьной программе. Объясняю сложное простыми словами.', 8, 1800, ['online', 'offline'], [['math', 'ЕНТ', 1800], ['math', '5–9 класс', 1500]]],
    ['mikhail@tutorgo.kz', 'От школьной программы до олимпиад по математике и физике.', 6, 2000, ['online'], [['math', 'Олимпиады', 2200], ['physics', '10–11 класс', 2000]]],
    ['dana@tutorgo.kz', 'IELTS и разговорный английский. Занятия онлайн и офлайн в Астане.', 5, 2500, ['online', 'offline'], [['english', 'IELTS', 2500]]],
  ];
  for (const [email, bio, exp, rate, formats, subjects] of tutors) {
    const { rows } = await pool.query('SELECT id FROM users WHERE lower(email) = $1', [email]);
    const id = rows[0].id;
    await pool.query(
      `INSERT INTO tutor_profiles (user_id, bio, education, experience_years, hourly_rate, city, formats, meeting_url)
       VALUES ($1,$2,'КазНУ им. аль-Фараби',$3,$4,'Астана',$5::lesson_format[],'https://meet.example.com/demo-room')
       ON CONFLICT (user_id) DO NOTHING`,
      [id, bio, exp, rate, formats],
    );
    for (const [slug, level, price] of subjects) {
      await pool.query(
        `INSERT INTO tutor_subjects (tutor_id, subject_id, level, price) SELECT $1, id, $3, $4 FROM subjects WHERE slug = $2 ON CONFLICT DO NOTHING`,
        [id, slug, level, price],
      );
    }
    if (!(await pool.query('SELECT 1 FROM tutor_availability WHERE tutor_id = $1', [id])).rowCount) {
      for (const wd of [1, 2, 3, 4, 5]) {
        await pool.query(`INSERT INTO tutor_availability (tutor_id, weekday, start_time, end_time) VALUES ($1,$2,'16:00','21:00')`, [id, wd]);
      }
    }
  }
}

/**
 * Bulk data for the P-01 load measurement (docs/09-verification-plan.md): N tutors and M bookings.
 * Uses set-based SQL; booking intervals are generated so they never overlap per tutor.
 */
export async function seedLoad(pool: Pool, tutors = 1000, bookings = 10000) {
  const hash = await bcrypt.hash('Load12345!', 4);
  await pool.query(
    `INSERT INTO users (email, password_hash, role, full_name)
     SELECT 'load_tutor_' || g || '@load.test', $1, 'tutor', 'Load Tutor ' || g FROM generate_series(1, $2) g
     ON CONFLICT DO NOTHING`, [hash, tutors]);
  await pool.query(
    `INSERT INTO users (email, password_hash, role, full_name)
     SELECT 'load_student_' || g || '@load.test', $1, 'student', 'Load Student ' || g FROM generate_series(1, 200) g
     ON CONFLICT DO NOTHING`, [hash]);
  await pool.query(
    `INSERT INTO tutor_profiles (user_id, bio, education, experience_years, hourly_rate, city, formats, rating_avg, rating_count, is_verified)
     SELECT id, 'Load-test tutor profile with a sufficiently long biography.', 'University', (random()*20)::int, 1000 + (random()*4000)::int / 100 * 100,
            'Астана', CASE WHEN random() < 0.5 THEN '{online}' ELSE '{online,offline}' END::lesson_format[],
            round((3 + random()*2)::numeric, 2), (random()*80)::int, random() < 0.6
     FROM users WHERE email LIKE 'load_tutor_%' ON CONFLICT DO NOTHING`);
  await pool.query(
    `INSERT INTO tutor_subjects (tutor_id, subject_id, level, price)
     SELECT p.user_id, s.id, 'Школа', p.hourly_rate FROM tutor_profiles p JOIN users u ON u.id = p.user_id
     JOIN subjects s ON s.id = 1 + (abs(hashtext(p.user_id::text)) % 9) WHERE u.email LIKE 'load_tutor_%' ON CONFLICT DO NOTHING`);
  await pool.query(
    `INSERT INTO tutor_availability (tutor_id, weekday, start_time, end_time)
     SELECT p.user_id, d, '10:00', '20:00' FROM tutor_profiles p JOIN users u ON u.id = p.user_id, generate_series(1,5) d
     WHERE u.email LIKE 'load_tutor_%'`);
  // k-th booking of a tutor goes to day 1+k (one hour at 10:00), so intervals never overlap per tutor.
  await pool.query(
    `INSERT INTO bookings (student_id, tutor_id, subject_id, starts_at, ends_at, duration_minutes, format, price_amount, status, client_request_key)
     SELECT st.id, t.user_id, ts.subject_id,
            date_trunc('day', now()) + make_interval(days => 1 + k, hours => 10),
            date_trunc('day', now()) + make_interval(days => 1 + k, hours => 11),
            60, 'online', 2000, 'confirmed', 'seed-' || k || '-' || t.user_id
     FROM (SELECT p.user_id, row_number() OVER (ORDER BY p.user_id) AS rn
           FROM tutor_profiles p JOIN users u ON u.id = p.user_id WHERE u.email LIKE 'load_tutor_%') t
     JOIN LATERAL generate_series(0, ($1::int / $2::int) - 1) k ON true
     JOIN tutor_subjects ts ON ts.tutor_id = t.user_id
     JOIN LATERAL (SELECT id FROM users WHERE email LIKE 'load_student_%' ORDER BY id OFFSET ((t.rn + k) % 200) LIMIT 1) st ON true
     ON CONFLICT DO NOTHING`,
    [bookings, tutors],
  );
}
