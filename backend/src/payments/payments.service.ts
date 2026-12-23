import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes, randomUUID } from 'crypto';
import { AuthUser } from '../common/auth.types';
import { Database } from '../db/database';
import { canPay } from '../bookings/booking-rules';
import { notify } from '../notifications/notifications.service';
import { sign, verifySignature } from './signature';

export interface ProviderEvent {
  eventId: string;
  type: 'payment.succeeded' | 'payment.failed';
  paymentId: string;
  amount: number;
  currency: string;
}

export type WebhookOutcome = 'confirmed' | 'duplicate' | 'failed_recorded' | 'already_paid' | 'late_payment' | 'amount_mismatch' | 'unknown_payment';

@Injectable()
export class PaymentsService {
  constructor(private readonly db: Database, private readonly config: ConfigService) {}

  private get secret() { return this.config.getOrThrow<string>('PAYMENT_WEBHOOK_SECRET'); }

  /** FR-11: checkout only for an accepted, unexpired, pending booking owned by the student. */
  async checkout(student: AuthUser, bookingId: string) {
    return this.db.tx(async (c) => {
      const { rows } = await c.query(
        `SELECT id, student_id, status, tutor_accepted_at, expires_at, starts_at, ends_at, price_amount, currency
         FROM bookings WHERE id = $1 AND student_id = $2 FOR UPDATE`,
        [bookingId, student.id],
      );
      const b = rows[0];
      if (!b) throw new NotFoundException('Booking not found');
      if (!canPay({ status: b.status, tutorAcceptedAt: b.tutor_accepted_at, expiresAt: b.expires_at, startsAt: b.starts_at, endsAt: b.ends_at }, new Date())) {
        throw new ConflictException('Booking is not payable: it must be accepted by the tutor and not expired');
      }
      const existing = await c.query(`SELECT id, provider_tx_id, amount, currency FROM payments WHERE booking_id = $1 AND status = 'pending'`, [bookingId]);
      const pay = existing.rows[0]
        ?? (await c.query(
          `INSERT INTO payments (booking_id, amount, currency, provider_tx_id) VALUES ($1,$2,$3,$4) RETURNING id, provider_tx_id, amount, currency`,
          [bookingId, b.price_amount, b.currency, `sbx_${randomBytes(9).toString('hex')}`],
        )).rows[0];
      return { paymentId: pay.id, providerTxId: pay.provider_tx_id, amount: pay.amount, currency: String(pay.currency).trim(), payBefore: b.expires_at };
    });
  }

  /**
   * Sandbox helper: acts as the provider and sends a correctly signed callback through the same
   * verified webhook path. Disabled unless PAYMENT_SANDBOX_ENABLED=true.
   */
  async sandboxPay(student: AuthUser, paymentId: string, outcome: 'success' | 'fail') {
    if (String(this.config.get('PAYMENT_SANDBOX_ENABLED')) !== 'true') throw new ForbiddenException('Sandbox payments are disabled');
    const { rows } = await this.db.query(
      `SELECT p.id, p.amount, p.currency FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE p.id = $1 AND b.student_id = $2`,
      [paymentId, student.id],
    );
    if (!rows[0]) throw new NotFoundException('Payment not found');
    const event: ProviderEvent = {
      eventId: `evt_${randomUUID()}`,
      type: outcome === 'success' ? 'payment.succeeded' : 'payment.failed',
      paymentId, amount: rows[0].amount, currency: String(rows[0].currency).trim(),
    };
    const raw = JSON.stringify(event);
    return this.handleWebhook(raw, sign(raw, this.secret));
  }

  async handleWebhook(rawBody: string | Buffer | undefined, signature: string | undefined) {
    if (!rawBody || !verifySignature(rawBody, signature, this.secret)) throw new UnauthorizedException('Invalid signature');
    let ev: ProviderEvent;
    try {
      ev = JSON.parse(rawBody.toString());
    } catch {
      throw new BadRequestException('Malformed event');
    }
    if (!ev || typeof ev.eventId !== 'string' || typeof ev.paymentId !== 'string' || !['payment.succeeded', 'payment.failed'].includes(ev.type)) {
      throw new BadRequestException('Malformed event');
    }
    if (!/^[0-9a-f-]{36}$/i.test(ev.paymentId)) throw new BadRequestException('Malformed event');

    return this.db.tx(async (c): Promise<{ outcome: WebhookOutcome }> => {
      const dedupe = await c.query(
        `INSERT INTO payment_events (provider_event_id, event_type, outcome, payload) VALUES ($1,$2,'processing',$3) ON CONFLICT DO NOTHING`,
        [ev.eventId, ev.type, JSON.stringify(ev)],
      );
      if (!dedupe.rowCount) return { outcome: 'duplicate' }; // repeated provider event: no new side effects

      const record = async (outcome: WebhookOutcome, paymentId: string | null) => {
        await c.query('UPDATE payment_events SET outcome = $2, payment_id = $3 WHERE provider_event_id = $1', [ev.eventId, outcome, paymentId]);
        return { outcome };
      };

      // Lock order: booking first, then payment — same order everywhere avoids deadlocks.
      const link = await c.query('SELECT booking_id FROM payments WHERE id = $1', [ev.paymentId]);
      if (!link.rows[0]) return record('unknown_payment', null);
      const bk = await c.query(
        `SELECT id, student_id, tutor_id, status, tutor_accepted_at, expires_at, starts_at, ends_at FROM bookings WHERE id = $1 FOR UPDATE`,
        [link.rows[0].booking_id],
      );
      const b = bk.rows[0];
      const pay = (await c.query('SELECT id, amount, currency, status FROM payments WHERE id = $1 FOR UPDATE', [ev.paymentId])).rows[0];

      if (ev.type === 'payment.failed') {
        if (pay.status === 'pending') await c.query(`UPDATE payments SET status = 'failed' WHERE id = $1`, [pay.id]);
        return record('failed_recorded', pay.id);
      }
      if (pay.status === 'success') return record('already_paid', pay.id);
      if (ev.amount !== pay.amount || String(ev.currency).trim() !== String(pay.currency).trim()) {
        await c.query(`INSERT INTO reconciliation_items (payment_id, booking_id, reason) VALUES ($1,$2,'amount/currency mismatch in provider event')`, [pay.id, b.id]);
        return record('amount_mismatch', pay.id);
      }
      const payable = canPay(
        { status: b.status, tutorAcceptedAt: b.tutor_accepted_at, expiresAt: b.expires_at, startsAt: b.starts_at, endsAt: b.ends_at },
        new Date(),
      );
      if (!payable) {
        // Money taken but booking cancelled/expired: never revive it; route to refund/reconciliation.
        await c.query(`UPDATE payments SET status = 'refund_pending', paid_at = now() WHERE id = $1`, [pay.id]);
        await c.query(`INSERT INTO reconciliation_items (payment_id, booking_id, reason) VALUES ($1,$2,'late payment for non-payable booking')`, [pay.id, b.id]);
        return record('late_payment', pay.id);
      }
      await c.query(`UPDATE payments SET status = 'success', paid_at = now() WHERE id = $1`, [pay.id]);
      await c.query(
        `UPDATE bookings SET status = 'confirmed', expires_at = NULL, updated_at = now(),
           meeting_url = (SELECT meeting_url FROM tutor_profiles WHERE user_id = bookings.tutor_id)
         WHERE id = $1`,
        [b.id],
      );
      await notify(c, b.student_id, 'booking.confirmed', { bookingId: b.id }, `confirmed:${b.id}`);
      await notify(c, b.tutor_id, 'booking.confirmed', { bookingId: b.id }, `confirmed:${b.id}`);
      return record('confirmed', pay.id);
    });
  }
}
