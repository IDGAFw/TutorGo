import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthUser } from '../common/auth.types';
import { Database } from '../db/database';
import { recalcRating } from '../bookings/bookings.service';

@Injectable()
export class AdminService {
  constructor(private readonly db: Database) {}

  listUsers(role?: string) {
    return this.db.query(
      `SELECT id, email, role, full_name AS "fullName", is_active AS "isActive", created_at AS "createdAt" FROM users
       WHERE ($1::user_role IS NULL OR role = $1::user_role) ORDER BY created_at DESC LIMIT 200`, [role ?? null]).then((r) => r.rows);
  }

  /** FR-17: deactivation blocks login, refresh and every protected call; refresh sessions are revoked; action audited. */
  async setActive(admin: AuthUser, userId: string, active: boolean) {
    if (admin.id === userId) throw new BadRequestException('Admins cannot change their own status');
    return this.db.tx(async (c) => {
      const { rows } = await c.query('UPDATE users SET is_active = $2 WHERE id = $1 AND role <> \'admin\' RETURNING id, is_active AS "isActive"', [userId, active]);
      if (!rows[0]) throw new NotFoundException('User not found');
      if (!active) await c.query('UPDATE refresh_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
      await c.query(`INSERT INTO audit_log (actor_id, action, target_type, target_id) VALUES ($1,$2,'user',$3)`,
        [admin.id, active ? 'user.activate' : 'user.deactivate', userId]);
      return rows[0];
    });
  }

  async hideReview(admin: AuthUser, reviewId: string) {
    return this.db.tx(async (c) => {
      const { rows } = await c.query('UPDATE reviews SET is_hidden = true WHERE id = $1 RETURNING tutor_id', [reviewId]);
      if (!rows[0]) throw new NotFoundException('Review not found');
      await recalcRating(c, rows[0].tutor_id);
      await c.query(`INSERT INTO audit_log (actor_id, action, target_type, target_id) VALUES ($1,'review.hide','review',$2)`, [admin.id, reviewId]);
      return { id: reviewId, isHidden: true };
    });
  }

  reconciliation() {
    return this.db.query(
      `SELECT id, payment_id AS "paymentId", booking_id AS "bookingId", reason, resolved, created_at AS "createdAt"
       FROM reconciliation_items ORDER BY created_at DESC LIMIT 200`).then((r) => r.rows);
  }

  auditLog() {
    return this.db.query(
      `SELECT id, actor_id AS "actorId", action, target_type AS "targetType", target_id AS "targetId", details, created_at AS "createdAt"
       FROM audit_log ORDER BY created_at DESC LIMIT 200`).then((r) => r.rows);
  }

  // ---- payouts (FR-16): pending → processing → completed ----------------------------------------
  listOwnPayouts(tutorId: string) {
    return this.db.query(
      `SELECT id, booking_id AS "bookingId", amount, currency, status, created_at AS "createdAt" FROM payouts WHERE tutor_id = $1 ORDER BY created_at DESC`,
      [tutorId]).then((r) => r.rows);
  }

  async advancePayout(admin: AuthUser, id: string) {
    return this.db.tx(async (c) => {
      const cur = await c.query('SELECT status FROM payouts WHERE id = $1 FOR UPDATE', [id]);
      if (!cur.rows[0]) throw new NotFoundException('Payout not found');
      const next = ({ pending: 'processing', processing: 'completed' } as Record<string, string>)[cur.rows[0].status];
      if (!next) throw new ConflictException('Payout is already completed');
      await c.query('UPDATE payouts SET status = $2::payout_status WHERE id = $1', [id, next]);
      await c.query(`INSERT INTO audit_log (actor_id, action, target_type, target_id, details) VALUES ($1,'payout.advance','payout',$2,$3)`,
        [admin.id, id, JSON.stringify({ to: next })]);
      return { id, status: next };
    });
  }
}
