import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PoolClient } from 'pg';
import { AuthUser } from '../common/auth.types';
import { Database, Queryable } from '../db/database';
import { notify } from '../notifications/notifications.service';
import { isWithinAvailability, overlaps, Window } from '../tutors/slots';
import {
  BookingState, canCancel, canComplete, canDecline, canTutorAccept, paymentDeadline, priceFor, responseDeadline,
} from './booking-rules';
import { CreateBookingDto, ReviewDto } from './bookings.dto';

const COLS = `b.id, b.student_id AS "studentId", b.tutor_id AS "tutorId", b.subject_id AS "subjectId", b.starts_at AS "startsAt",
  b.ends_at AS "endsAt", b.duration_minutes AS "durationMinutes", b.format, b.price_amount AS "priceAmount", b.currency,
  b.status, b.tutor_accepted_at AS "tutorAcceptedAt", b.expires_at AS "expiresAt", b.cancel_reason AS "cancelReason",
  b.meeting_url AS "meetingUrl", b.created_at AS "createdAt"`;

const toState = (r: any): BookingState => ({
  status: r.status, tutorAcceptedAt: r.tutorAcceptedAt, expiresAt: r.expiresAt, startsAt: r.startsAt, endsAt: r.endsAt,
});

@Injectable()
export class BookingsService {
  private readonly log = new Logger(BookingsService.name);

  constructor(private readonly db: Database, private readonly config: ConfigService) {}

  private get responseHours() { return Number(this.config.get('TUTOR_RESPONSE_HOURS') ?? 24); }
  private get paymentMinutes() { return Number(this.config.get('PAYMENT_WINDOW_MINUTES') ?? 15); }

  /** Cancels pending holds whose deadline passed so their slots are free again (docs/07-architecture.md). */
  async releaseExpired(q: Queryable = this.db, tutorId?: string): Promise<number> {
    const { rows } = await q.query(
      `UPDATE bookings SET status = 'cancelled', cancel_reason = 'expired', updated_at = now()
       WHERE status = 'pending' AND expires_at <= now() AND ($1::uuid IS NULL OR tutor_id = $1)
       RETURNING id, student_id, tutor_id`,
      [tutorId ?? null],
    );
    for (const r of rows) {
      await notify(q, r.student_id, 'booking.expired', { bookingId: r.id }, `expired:${r.id}`);
      await notify(q, r.tutor_id, 'booking.expired', { bookingId: r.id }, `expired:${r.id}`);
    }
    return rows.length;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async expireJob() {
    try {
      const n = await this.releaseExpired();
      if (n) this.log.log(`Released ${n} expired booking hold(s)`);
    } catch (e) {
      this.log.error((e as Error).message);
    }
  }

  async create(student: AuthUser, dto: CreateBookingDto) {
    const existing = await this.findByKey(student.id, dto.clientRequestKey);
    if (existing) return existing;

    const duration = dto.durationMinutes ?? 60;
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(startsAt.getTime() + duration * 60_000);
    const now = new Date();
    if (startsAt <= now) throw new BadRequestException('Lesson must start in the future');
    if (dto.tutorId === student.id) throw new BadRequestException('Cannot book yourself');

    try {
      return await this.db.tx(async (c) => {
        await this.releaseExpired(c, dto.tutorId);
        const prof = await c.query(
          `SELECT p.timezone, p.formats FROM tutor_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = $1 AND u.is_active`,
          [dto.tutorId],
        );
        if (!prof.rows[0]) throw new NotFoundException('Tutor not found');
        if (!prof.rows[0].formats.includes(dto.format)) throw new BadRequestException('Tutor does not offer this format');

        const subj = await c.query('SELECT level, price FROM tutor_subjects WHERE tutor_id = $1 AND subject_id = $2', [dto.tutorId, dto.subjectId]);
        let chosen = subj.rows[0];
        if (dto.level) chosen = subj.rows.find((r) => r.level === dto.level);
        else if (subj.rows.length > 1) throw new BadRequestException('Specify the subject level');
        if (!chosen) throw new BadRequestException('Tutor does not teach this subject/level');

        const win = await c.query(`SELECT weekday, to_char(start_time,'HH24:MI') AS start, to_char(end_time,'HH24:MI') AS "end" FROM tutor_availability WHERE tutor_id = $1`, [dto.tutorId]);
        if (!isWithinAvailability(win.rows as Window[], prof.rows[0].timezone, startsAt, endsAt)) {
          throw new BadRequestException('Requested time is outside the tutor availability');
        }
        const off = await c.query('SELECT starts_at, ends_at FROM tutor_time_off WHERE tutor_id = $1 AND ends_at > $2 AND starts_at < $3', [dto.tutorId, startsAt, endsAt]);
        if (off.rows.some((o) => overlaps({ start: startsAt, end: endsAt }, { start: o.starts_at, end: o.ends_at }))) {
          throw new BadRequestException('Tutor is unavailable at this time');
        }

        const { rows } = await c.query(
          `INSERT INTO bookings (student_id, tutor_id, subject_id, starts_at, ends_at, duration_minutes, format, price_amount, expires_at, client_request_key)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [student.id, dto.tutorId, dto.subjectId, startsAt, endsAt, duration, dto.format, priceFor(chosen.price, duration),
           responseDeadline(now, startsAt, this.responseHours), dto.clientRequestKey],
        );
        await notify(c, dto.tutorId, 'booking.requested', { bookingId: rows[0].id }, `requested:${rows[0].id}`);
        return this.fetchOne(c, rows[0].id);
      });
    } catch (e: any) {
      if (e.code === '23P01') throw new ConflictException('This time slot is already taken');
      if (e.code === '23505') {
        const again = await this.findByKey(student.id, dto.clientRequestKey);
        if (again) return again; // concurrent retry with the same idempotency key
      }
      throw e;
    }
  }

  private async findByKey(studentId: string, key: string) {
    const { rows } = await this.db.query(`SELECT ${COLS} FROM bookings b WHERE b.student_id = $1 AND b.client_request_key = $2`, [studentId, key]);
    return rows[0] ? this.present(rows[0]) : null;
  }

  private async fetchOne(q: Queryable, id: string) {
    const { rows } = await q.query(`SELECT ${COLS} FROM bookings b WHERE b.id = $1`, [id]);
    return this.present(rows[0]);
  }

  /** The tutor's meeting link is disclosed only for paid (confirmed/completed) bookings. */
  private present(r: any) {
    if (!['confirmed', 'completed'].includes(r.status)) r.meetingUrl = null;
    return r;
  }

  async listMine(user: AuthUser, status?: string) {
    const col = user.role === 'tutor' ? 'b.tutor_id' : 'b.student_id';
    const { rows } = await this.db.query(
      `SELECT ${COLS}, su.full_name AS "studentName", tu.full_name AS "tutorName", s.name_ru AS "subjectName"
       FROM bookings b JOIN users su ON su.id = b.student_id JOIN users tu ON tu.id = b.tutor_id JOIN subjects s ON s.id = b.subject_id
       WHERE ${col} = $1 AND ($2::booking_status IS NULL OR b.status = $2::booking_status)
       ORDER BY b.starts_at DESC LIMIT 200`,
      [user.id, status ?? null],
    );
    return rows.map((r) => this.present(r));
  }

  /** Participants only; anyone else gets 404 so IDs cannot be probed (T-03). */
  async getForParticipant(user: AuthUser, id: string) {
    const { rows } = await this.db.query(`SELECT ${COLS} FROM bookings b WHERE b.id = $1 AND (b.student_id = $2 OR b.tutor_id = $2)`, [id, user.id]);
    if (!rows[0]) throw new NotFoundException('Booking not found');
    return this.present(rows[0]);
  }

  private async lock(c: PoolClient, id: string, user: AuthUser, as: 'tutor' | 'student' | 'any') {
    const { rows } = await c.query(`SELECT ${COLS} FROM bookings b WHERE b.id = $1 FOR UPDATE`, [id]);
    const b = rows[0];
    const isTutor = b && b.tutorId === user.id;
    const isStudent = b && b.studentId === user.id;
    const allowed = as === 'tutor' ? isTutor : as === 'student' ? isStudent : isTutor || isStudent;
    if (!b || !(isTutor || isStudent)) throw new NotFoundException('Booking not found');
    if (!allowed) throw new ForbiddenException('Not allowed for your role in this booking');
    return b;
  }

  async accept(tutor: AuthUser, id: string) {
    const result = await this.db.tx(async (c) => {
      const b = await this.lock(c, id, tutor, 'tutor');
      const now = new Date();
      if (b.status === 'pending' && b.expiresAt <= now) {
        await this.releaseExpired(c, b.tutorId); // persist the release; the error is thrown after commit
        return { expired: true as const };
      }
      if (!canTutorAccept(toState(b), now)) throw new ConflictException('Booking cannot be accepted in its current state');
      await c.query(
        `UPDATE bookings SET tutor_accepted_at = $2, expires_at = $3, updated_at = now() WHERE id = $1`,
        [id, now, paymentDeadline(now, b.startsAt, this.paymentMinutes)],
      );
      await notify(c, b.studentId, 'booking.accepted', { bookingId: id }, `accepted:${id}`);
      return { expired: false as const, booking: await this.fetchOne(c, id) };
    });
    if (result.expired) throw new ConflictException('Request has expired');
    return result.booking;
  }

  async decline(tutor: AuthUser, id: string, reason: string) {
    return this.db.tx(async (c) => {
      const b = await this.lock(c, id, tutor, 'tutor');
      if (!canDecline(toState(b), new Date())) throw new ConflictException('Booking cannot be declined in its current state');
      await this.cancelRow(c, b, tutor.id, `declined: ${reason}`);
      await notify(c, b.studentId, 'booking.declined', { bookingId: id }, `declined:${id}`);
      return this.fetchOne(c, id);
    });
  }

  async cancel(user: AuthUser, id: string, reason: string) {
    return this.db.tx(async (c) => {
      const b = await this.lock(c, id, user, 'any');
      if (!canCancel(toState(b), new Date())) throw new ConflictException('Booking cannot be cancelled in its current state');
      const wasConfirmed = b.status === 'confirmed';
      await this.cancelRow(c, b, user.id, reason);
      if (wasConfirmed) {
        // paid amount enters the sandbox refund/reconciliation workflow
        const pay = await c.query(`UPDATE payments SET status = 'refund_pending' WHERE booking_id = $1 AND status = 'success' RETURNING id`, [id]);
        for (const p of pay.rows) {
          await c.query(`INSERT INTO reconciliation_items (payment_id, booking_id, reason) VALUES ($1,$2,'refund after cancellation of confirmed booking')`, [p.id, id]);
        }
      }
      const other = user.id === b.studentId ? b.tutorId : b.studentId;
      await notify(c, other, 'booking.cancelled', { bookingId: id }, `cancelled:${id}`);
      return this.fetchOne(c, id);
    });
  }

  private cancelRow(c: PoolClient, b: any, byUserId: string, reason: string) {
    return c.query(
      `UPDATE bookings SET status = 'cancelled', cancel_reason = $2, cancelled_by = $3, expires_at = NULL, updated_at = now() WHERE id = $1`,
      [b.id, reason, byUserId],
    );
  }

  async complete(tutor: AuthUser, id: string) {
    return this.db.tx(async (c) => {
      const b = await this.lock(c, id, tutor, 'tutor');
      if (!canComplete(toState(b), new Date())) throw new ConflictException('Only a confirmed booking can be completed after its end time');
      await c.query(`UPDATE bookings SET status = 'completed', updated_at = now() WHERE id = $1`, [id]);
      // FR-16: at most one payout per paid booking (UNIQUE booking_id)
      await c.query(
        `INSERT INTO payouts (tutor_id, booking_id, amount, currency)
         SELECT $1, $2, p.amount, p.currency FROM payments p WHERE p.booking_id = $2 AND p.status = 'success'
         ON CONFLICT (booking_id) DO NOTHING`,
        [b.tutorId, id],
      );
      await notify(c, b.studentId, 'booking.completed', { bookingId: id }, `completed:${id}`);
      return this.fetchOne(c, id);
    });
  }

  // ---- reviews (FR-12) -------------------------------------------------------------------------

  async review(student: AuthUser, bookingId: string, dto: ReviewDto) {
    return this.db.tx(async (c) => {
      const b = await this.lock(c, bookingId, student, 'student');
      if (b.status !== 'completed') throw new ConflictException('Only completed bookings can be reviewed');
      try {
        const { rows } = await c.query(
          `INSERT INTO reviews (booking_id, student_id, tutor_id, rating, comment) VALUES ($1,$2,$3,$4,$5)
           RETURNING id, rating, comment, created_at AS "createdAt"`,
          [bookingId, student.id, b.tutorId, dto.rating, dto.comment],
        );
        await recalcRating(c, b.tutorId);
        return rows[0];
      } catch (e: any) {
        if (e.code === '23505') throw new ConflictException('Booking is already reviewed');
        throw e;
      }
    });
  }

  // ---- messages (FR-14) ------------------------------------------------------------------------

  async sendMessage(user: AuthUser, bookingId: string, body: string) {
    const b = await this.getForParticipant(user, bookingId);
    const { rows } = await this.db.query(
      `INSERT INTO messages (booking_id, sender_id, body) VALUES ($1,$2,$3) RETURNING id, body, created_at AS "createdAt"`,
      [bookingId, user.id, body],
    );
    const other = user.id === b.studentId ? b.tutorId : b.studentId;
    await notify(this.db, other, 'message.new', { bookingId }, `msg:${rows[0].id}`);
    return rows[0];
  }

  async readMessages(user: AuthUser, bookingId: string) {
    await this.getForParticipant(user, bookingId);
    const { rows } = await this.db.query(
      `SELECT id, sender_id AS "senderId", body, read_at AS "readAt", created_at AS "createdAt" FROM messages WHERE booking_id = $1 ORDER BY created_at`,
      [bookingId],
    );
    await this.db.query('UPDATE messages SET read_at = now() WHERE booking_id = $1 AND sender_id <> $2 AND read_at IS NULL', [bookingId, user.id]);
    return rows.map((m) => ({ ...m, unread: m.senderId !== user.id && !m.readAt }));
  }
}

/** Recomputes the aggregate rating from visible reviews. */
export async function recalcRating(q: Queryable, tutorId: string) {
  await q.query(
    `UPDATE tutor_profiles SET
       rating_avg = COALESCE((SELECT round(avg(rating)::numeric, 2) FROM reviews WHERE tutor_id = $1 AND NOT is_hidden), 0),
       rating_count = (SELECT count(*) FROM reviews WHERE tutor_id = $1 AND NOT is_hidden)
     WHERE user_id = $1`,
    [tutorId],
  );
}
