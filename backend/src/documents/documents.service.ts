import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { join } from 'path';
import { AuthUser } from '../common/auth.types';
import { Database } from '../db/database';
import { notify } from '../notifications/notifications.service';
import { detectFileType } from './file-type';

export const MAX_DOC_BYTES = 10 * 1024 * 1024;

@Injectable()
export class DocumentsService {
  constructor(private readonly db: Database, private readonly config: ConfigService) {}

  private get dir() { return this.config.get<string>('UPLOAD_DIR') ?? './storage/documents'; }

  async upload(tutor: AuthUser, file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('File is required (field "file")');
    if (file.size > MAX_DOC_BYTES) throw new BadRequestException('File exceeds 10 MB');
    const type = detectFileType(file.buffer);
    if (!type) throw new BadRequestException('Only PDF, JPEG and PNG files are allowed');
    const prof = await this.db.query('SELECT 1 FROM tutor_profiles WHERE user_id = $1', [tutor.id]);
    if (!prof.rowCount) throw new ConflictException('Create the tutor profile first');
    const key = randomUUID(); // object key is random; user-supplied names never touch the file system
    await mkdir(this.dir, { recursive: true });
    await writeFile(join(this.dir, key), file.buffer, { mode: 0o600 });
    const safeName = file.originalname.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'document';
    const { rows } = await this.db.query(
      `INSERT INTO tutor_documents (tutor_id, object_key, original_name, mime_type, size_bytes) VALUES ($1,$2,$3,$4,$5)
       RETURNING id, original_name AS "originalName", mime_type AS "mimeType", size_bytes AS "sizeBytes", status, created_at AS "createdAt"`,
      [tutor.id, key, safeName, type.mime, file.size],
    );
    return rows[0];
  }

  listOwn(tutorId: string) {
    return this.db.query(
      `SELECT id, original_name AS "originalName", mime_type AS "mimeType", size_bytes AS "sizeBytes", status,
              decision_reason AS "decisionReason", created_at AS "createdAt"
       FROM tutor_documents WHERE tutor_id = $1 ORDER BY created_at DESC`, [tutorId]).then((r) => r.rows);
  }

  listForAdmin(status?: string) {
    return this.db.query(
      `SELECT d.id, d.tutor_id AS "tutorId", u.full_name AS "tutorName", d.original_name AS "originalName", d.mime_type AS "mimeType",
              d.size_bytes AS "sizeBytes", d.status, d.decision_reason AS "decisionReason", d.created_at AS "createdAt"
       FROM tutor_documents d JOIN users u ON u.id = d.tutor_id
       WHERE ($1::document_status IS NULL OR d.status = $1::document_status) ORDER BY d.created_at LIMIT 200`, [status ?? null]).then((r) => r.rows);
  }

  /** Owner or admin only; everybody else (including other tutors and students) gets 404. */
  async download(user: AuthUser, id: string) {
    const { rows } = await this.db.query('SELECT tutor_id, object_key, mime_type, original_name FROM tutor_documents WHERE id = $1', [id]);
    const d = rows[0];
    if (!d || (user.role !== 'admin' && d.tutor_id !== user.id)) throw new NotFoundException('Document not found');
    return { buffer: await readFile(join(this.dir, d.object_key)), mime: d.mime_type as string, name: d.original_name as string };
  }

  /** FR-06: admin decision. Rejection needs a reason; the verified badge follows approved documents. */
  async review(admin: AuthUser, id: string, decision: 'approved' | 'rejected', reason?: string) {
    if (decision === 'rejected' && !reason?.trim()) throw new BadRequestException('Rejection requires a reason');
    return this.db.tx(async (c) => {
      const cur = await c.query('SELECT tutor_id, status FROM tutor_documents WHERE id = $1 FOR UPDATE', [id]);
      if (!cur.rows[0]) throw new NotFoundException('Document not found');
      if (cur.rows[0].status !== 'pending') throw new ConflictException('Document already reviewed');
      const tutorId = cur.rows[0].tutor_id;
      await c.query(
        `UPDATE tutor_documents SET status = $2, decision_reason = $3, reviewed_by = $4, reviewed_at = now() WHERE id = $1`,
        [id, decision, reason?.trim() ?? null, admin.id],
      );
      await c.query(
        `UPDATE tutor_profiles SET is_verified = EXISTS (SELECT 1 FROM tutor_documents WHERE tutor_id = $1 AND status = 'approved') WHERE user_id = $1`,
        [tutorId],
      );
      await c.query(`INSERT INTO audit_log (actor_id, action, target_type, target_id, details) VALUES ($1,$2,'tutor_document',$3,$4)`,
        [admin.id, `document.${decision}`, id, JSON.stringify({ tutorId, reason: reason ?? null })]);
      await notify(c, tutorId, `document.${decision}`, { documentId: id, reason: reason ?? null }, `doc:${id}`);
      return { id, status: decision };
    });
  }
}

export function assertOwnerOrAdmin(user: AuthUser, ownerId: string) {
  if (user.role !== 'admin' && user.id !== ownerId) throw new ForbiddenException();
}
