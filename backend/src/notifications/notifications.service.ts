import { Injectable, NotFoundException } from '@nestjs/common';
import { Database, Queryable } from '../db/database';

/** Writes a notification inside the caller's transaction; a repeated dedupKey is ignored (FR-15, T-15). */
export async function notify(q: Queryable, userId: string, type: string, payload: object, dedupKey: string) {
  await q.query(
    `INSERT INTO notifications (user_id, type, payload, dedup_key) VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, dedup_key) DO NOTHING`,
    [userId, type, JSON.stringify(payload), dedupKey],
  );
}

@Injectable()
export class NotificationsService {
  constructor(private readonly db: Database) {}

  async list(userId: string) {
    const { rows } = await this.db.query(
      `SELECT id, type, payload, is_read AS "isRead", created_at AS "createdAt" FROM notifications
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [userId],
    );
    return { items: rows, unread: rows.filter((r) => !r.isRead).length };
  }

  async markRead(userId: string, id: string) {
    const { rowCount } = await this.db.query('UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2', [id, userId]);
    if (!rowCount) throw new NotFoundException('Notification not found');
  }
}
