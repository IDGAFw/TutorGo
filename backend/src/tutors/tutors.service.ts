import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DateTime } from 'luxon';
import { Database } from '../db/database';
import { generateSlots, Interval, Window } from './slots';
import { SearchDto, SetAvailabilityDto, SetSubjectsDto, TimeOffDto, UpsertProfileDto } from './tutors.dto';

@Injectable()
export class TutorsService {
  constructor(private readonly db: Database) {}

  listSubjects() {
    return this.db.query('SELECT id, slug, name_ru AS "nameRu" FROM subjects ORDER BY name_ru').then((r) => r.rows);
  }

  async upsertProfile(userId: string, dto: UpsertProfileDto) {
    await this.db.query(
      `INSERT INTO tutor_profiles (user_id, bio, education, experience_years, hourly_rate, city, timezone, formats, meeting_url)
       VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7,'Asia/Almaty'),$8::lesson_format[],$9)
       ON CONFLICT (user_id) DO UPDATE SET bio=$2, education=$3, experience_years=$4, hourly_rate=$5, city=$6,
         timezone=COALESCE($7, tutor_profiles.timezone), formats=$8::lesson_format[], meeting_url=$9, updated_at=now()`,
      [userId, dto.bio, dto.education, dto.experienceYears, dto.hourlyRate, dto.city ?? null, dto.timezone ?? null, dto.formats, dto.meetingUrl ?? null],
    );
    return this.getOwnProfile(userId);
  }

  async getOwnProfile(userId: string) {
    const { rows } = await this.db.query(
      `SELECT p.*, u.full_name FROM tutor_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1`,
      [userId],
    );
    if (!rows[0]) throw new NotFoundException('Profile not created yet');
    const r = rows[0];
    return {
      ...this.mapProfile(r),
      meetingUrl: r.meeting_url, // visible to the owner only
      subjects: await this.subjectsOf(userId),
    };
  }

  private mapProfile(r: any) {
    return {
      id: r.user_id,
      fullName: r.full_name,
      bio: r.bio,
      education: r.education,
      experienceYears: r.experience_years,
      hourlyRate: r.hourly_rate,
      currency: r.currency.trim(),
      city: r.city,
      timezone: r.timezone,
      formats: r.formats,
      isVerified: r.is_verified,
      rating: Number(r.rating_avg),
      reviewCount: r.rating_count,
    };
  }

  private async subjectsOf(tutorId: string) {
    const { rows } = await this.db.query(
      `SELECT s.id AS "subjectId", s.slug, s.name_ru AS "nameRu", ts.level, ts.price
       FROM tutor_subjects ts JOIN subjects s ON s.id = ts.subject_id
       WHERE ts.tutor_id = $1 ORDER BY s.name_ru, ts.level`,
      [tutorId],
    );
    return rows;
  }

  async getPublicProfile(id: string) {
    const { rows } = await this.db.query(
      `SELECT p.*, u.full_name FROM tutor_profiles p JOIN users u ON u.id = p.user_id
       WHERE p.user_id = $1 AND u.is_active`,
      [id],
    );
    if (!rows[0]) throw new NotFoundException('Tutor not found');
    const reviews = await this.db.query(
      `SELECT r.id, r.rating, r.comment, r.created_at AS "createdAt", split_part(su.full_name, ' ', 1) AS "studentName"
       FROM reviews r JOIN users su ON su.id = r.student_id
       WHERE r.tutor_id = $1 AND NOT r.is_hidden ORDER BY r.created_at DESC LIMIT 20`,
      [id],
    );
    return { ...this.mapProfile(rows[0]), subjects: await this.subjectsOf(id), reviews: reviews.rows };
  }

  async setSubjects(tutorId: string, dto: SetSubjectsDto) {
    await this.requireProfile(tutorId);
    const keys = new Set(dto.subjects.map((s) => `${s.subjectId}:${s.level.toLowerCase()}`));
    if (keys.size !== dto.subjects.length) throw new BadRequestException('Duplicate subject/level entries');
    await this.db.tx(async (c) => {
      await c.query('DELETE FROM tutor_subjects WHERE tutor_id = $1', [tutorId]);
      for (const s of dto.subjects) {
        try {
          await c.query('INSERT INTO tutor_subjects (tutor_id, subject_id, level, price) VALUES ($1,$2,$3,$4)', [
            tutorId, s.subjectId, s.level, s.price,
          ]);
        } catch (e: any) {
          if (e.code === '23503') throw new BadRequestException(`Unknown subject ${s.subjectId}`);
          throw e;
        }
      }
    });
    return this.subjectsOf(tutorId);
  }

  private async requireProfile(tutorId: string) {
    const { rowCount } = await this.db.query('SELECT 1 FROM tutor_profiles WHERE user_id = $1', [tutorId]);
    if (!rowCount) throw new ConflictException('Create the tutor profile first');
  }

  // ---- availability --------------------------------------------------------------------------

  async getAvailability(tutorId: string) {
    const { rows } = await this.db.query(
      `SELECT id, weekday, to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS "end"
       FROM tutor_availability WHERE tutor_id = $1 ORDER BY weekday, start_time`,
      [tutorId],
    );
    return rows;
  }

  async setAvailability(tutorId: string, dto: SetAvailabilityDto) {
    await this.requireProfile(tutorId);
    const sorted = [...dto.windows].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
    for (const w of sorted) if (w.end <= w.start) throw new BadRequestException('Window end must be after start');
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].weekday === sorted[i - 1].weekday && sorted[i].start < sorted[i - 1].end) {
        throw new BadRequestException('Availability windows must not overlap');
      }
    }
    await this.db.tx(async (c) => {
      await c.query('DELETE FROM tutor_availability WHERE tutor_id = $1', [tutorId]);
      for (const w of sorted) {
        await c.query(
          `INSERT INTO tutor_availability (tutor_id, weekday, start_time, end_time) VALUES ($1,$2,$3::time,$4::time)`,
          [tutorId, w.weekday, w.start, w.end],
        );
      }
    });
    return this.getAvailability(tutorId);
  }

  async addTimeOff(tutorId: string, dto: TimeOffDto) {
    await this.requireProfile(tutorId);
    const s = new Date(dto.startsAt);
    const e = new Date(dto.endsAt);
    if (!(e > s)) throw new BadRequestException('endsAt must be after startsAt');
    const { rows } = await this.db.query(
      `INSERT INTO tutor_time_off (tutor_id, starts_at, ends_at, reason) VALUES ($1,$2,$3,$4)
       RETURNING id, starts_at AS "startsAt", ends_at AS "endsAt", reason`,
      [tutorId, s, e, dto.reason ?? null],
    );
    return rows[0];
  }

  listTimeOff(tutorId: string) {
    return this.db
      .query(`SELECT id, starts_at AS "startsAt", ends_at AS "endsAt", reason FROM tutor_time_off WHERE tutor_id = $1 ORDER BY starts_at`, [tutorId])
      .then((r) => r.rows);
  }

  async removeTimeOff(tutorId: string, id: string) {
    const { rowCount } = await this.db.query('DELETE FROM tutor_time_off WHERE id = $1 AND tutor_id = $2', [id, tutorId]);
    if (!rowCount) throw new NotFoundException('Time-off entry not found');
  }

  /** Free bookable slots for a tutor between `from` and `to` (FR-08). */
  async getSlots(tutorId: string, from: Date, to: Date, durationMinutes = 60, now = new Date()) {
    if (!(to > from)) throw new BadRequestException('`to` must be after `from`');
    if (to.getTime() - from.getTime() > 31 * 24 * 3600_000) throw new BadRequestException('Range is limited to 31 days');
    const prof = await this.db.query('SELECT timezone FROM tutor_profiles WHERE user_id = $1', [tutorId]);
    if (!prof.rows[0]) throw new NotFoundException('Tutor not found');
    const [win, off, bk] = await Promise.all([
      this.db.query(`SELECT weekday, to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end" FROM tutor_availability WHERE tutor_id = $1`, [tutorId]),
      this.db.query('SELECT starts_at, ends_at FROM tutor_time_off WHERE tutor_id = $1 AND ends_at > $2 AND starts_at < $3', [tutorId, from, to]),
      this.db.query(
        `SELECT starts_at, ends_at FROM bookings
         WHERE tutor_id = $1 AND ends_at > $2 AND starts_at < $3
           AND (status IN ('confirmed','completed') OR (status = 'pending' AND expires_at > now()))`,
        [tutorId, from, to],
      ),
    ]);
    const busy: Interval[] = [...off.rows, ...bk.rows].map((r) => ({ start: r.starts_at, end: r.ends_at }));
    const zone = prof.rows[0].timezone;
    const slots = generateSlots({ windows: win.rows as Window[], zone, from, to, durationMinutes, busy, now });
    return slots.map((s) => ({
      startsAt: s.start.toISOString(),
      endsAt: s.end.toISOString(),
      localStart: DateTime.fromJSDate(s.start, { zone }).toFormat("yyyy-LL-dd'T'HH:mm"),
    }));
  }

  // ---- search ---------------------------------------------------------------------------------

  /** FR-07: results match ALL provided filters; deterministic ordering for stable pagination. */
  async search(q: SearchDto) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 12;
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const where: string[] = ['u.is_active'];
    let priceExpr = 'p.hourly_rate';
    if (q.subject) {
      const sp = p(q.subject);
      priceExpr = `(SELECT MIN(ts.price) FROM tutor_subjects ts JOIN subjects s ON s.id = ts.subject_id WHERE ts.tutor_id = p.user_id AND s.slug = ${sp})`;
      where.push(`${priceExpr} IS NOT NULL`);
    }
    if (q.minPrice !== undefined) where.push(`${priceExpr} >= ${p(q.minPrice)}`);
    if (q.maxPrice !== undefined) where.push(`${priceExpr} <= ${p(q.maxPrice)}`);
    if (q.minRating !== undefined) where.push(`p.rating_avg >= ${p(q.minRating)}`);
    if (q.format) where.push(`${p(q.format)}::lesson_format = ANY(p.formats)`);
    if (q.verifiedOnly) where.push('p.is_verified');
    if (q.availableOn) {
      // cheap SQL prefilter on weekday; exact free-slot check follows below
      const d = p(q.availableOn);
      where.push(`EXISTS (SELECT 1 FROM tutor_availability a WHERE a.tutor_id = p.user_id AND a.weekday = EXTRACT(ISODOW FROM ${d}::date))`);
    }
    const base = `FROM tutor_profiles p JOIN users u ON u.id = p.user_id WHERE ${where.join(' AND ')}`;
    const select = `SELECT p.user_id AS id, u.full_name AS "fullName", p.bio, p.experience_years AS "experienceYears",
        ${priceExpr} AS price, p.currency, p.city, p.formats, p.is_verified AS "isVerified",
        p.rating_avg::float AS rating, p.rating_count AS "reviewCount",
        COALESCE((SELECT json_agg(json_build_object('slug', s.slug, 'nameRu', s.name_ru, 'level', ts.level, 'price', ts.price) ORDER BY s.name_ru, ts.level)
                  FROM tutor_subjects ts JOIN subjects s ON s.id = ts.subject_id WHERE ts.tutor_id = p.user_id), '[]') AS subjects
      ${base} ORDER BY p.rating_avg DESC, p.rating_count DESC, p.user_id`;

    if (!q.availableOn) {
      const total = Number((await this.db.query(`SELECT count(*) ${base}`, params)).rows[0].count);
      const { rows } = await this.db.query(`${select} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`, params);
      return { items: rows, page, pageSize, total };
    }
    // availability needs the exact slot computation → evaluate candidates (bounded) then paginate
    const { rows: candidates } = await this.db.query(`${select} LIMIT 500`, params);
    const day = DateTime.fromISO(q.availableOn, { zone: 'Asia/Almaty' });
    const checked: any[] = [];
    for (const c of candidates) {
      const tz = (await this.db.query('SELECT timezone FROM tutor_profiles WHERE user_id = $1', [c.id])).rows[0].timezone;
      const start = DateTime.fromISO(q.availableOn, { zone: tz }).startOf('day');
      const slots = await this.getSlots(c.id, start.toJSDate(), start.plus({ days: 1 }).toJSDate());
      if (slots.length) checked.push(c);
    }
    void day;
    return { items: checked.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: checked.length };
  }

  // ---- favorites (FR-13) ----------------------------------------------------------------------

  async addFavorite(studentId: string, tutorId: string) {
    try {
      await this.db.query('INSERT INTO favorites (student_id, tutor_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [studentId, tutorId]);
    } catch (e: any) {
      if (e.code === '23503') throw new NotFoundException('Tutor not found');
      throw e;
    }
  }

  removeFavorite(studentId: string, tutorId: string) {
    return this.db.query('DELETE FROM favorites WHERE student_id = $1 AND tutor_id = $2', [studentId, tutorId]);
  }

  listFavorites(studentId: string) {
    return this.db
      .query(
        `SELECT p.user_id AS id, u.full_name AS "fullName", p.hourly_rate AS "hourlyRate", p.rating_avg::float AS rating, p.is_verified AS "isVerified"
         FROM favorites f JOIN tutor_profiles p ON p.user_id = f.tutor_id JOIN users u ON u.id = p.user_id
         WHERE f.student_id = $1 ORDER BY f.created_at DESC`,
        [studentId],
      )
      .then((r) => r.rows);
  }
}
