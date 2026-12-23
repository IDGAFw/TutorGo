import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { Database } from '../db/database';
import { LoginDto, RegisterDto } from './auth.dto';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    private readonly db: Database,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  private publicUser(row: any) {
    return { id: row.id, email: row.email, role: row.role, fullName: row.full_name };
  }

  async register(dto: RegisterDto) {
    const hash = await bcrypt.hash(dto.password, Number(this.config.get('BCRYPT_ROUNDS') ?? 10));
    try {
      const { rows } = await this.db.query(
        `INSERT INTO users (email, password_hash, role, full_name) VALUES ($1, $2, $3, $4)
         RETURNING id, email, role, full_name`,
        [dto.email.trim(), hash, dto.role, dto.fullName.trim()],
      );
      return this.publicUser(rows[0]);
    } catch (e: any) {
      if (e.code === '23505') throw new ConflictException('Email is already registered');
      throw e;
    }
  }

  async login(dto: LoginDto): Promise<TokenPair & { user: ReturnType<AuthService['publicUser']> }> {
    const { rows } = await this.db.query(
      'SELECT id, email, role, full_name, password_hash, is_active FROM users WHERE lower(email) = lower($1)',
      [dto.email.trim()],
    );
    const row = rows[0];
    // Compare against a dummy hash when the user is unknown so response time does not reveal existence.
    const ok = await bcrypt.compare(dto.password, row?.password_hash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
    if (!row || !ok || !row.is_active) throw new UnauthorizedException('Invalid credentials');
    return { ...(await this.issueTokens(row.id, row.role)), user: this.publicUser(row) };
  }

  private async issueTokens(userId: string, role: string): Promise<TokenPair> {
    const ttl = Number(this.config.get('ACCESS_TOKEN_TTL_SECONDS') ?? 900);
    const accessToken = await this.jwt.signAsync({ sub: userId, role }, { expiresIn: ttl });
    const refreshToken = randomBytes(48).toString('base64url');
    const days = Number(this.config.get('REFRESH_TOKEN_TTL_DAYS') ?? 30);
    await this.db.query(
      `INSERT INTO refresh_sessions (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(days => $3))`,
      [userId, hashToken(refreshToken), days],
    );
    return { accessToken, refreshToken, expiresIn: ttl };
  }

  /** Rotates the refresh token: the presented token is revoked atomically and a new pair is issued. */
  async refresh(refreshToken: string): Promise<TokenPair> {
    const { rows } = await this.db.query(
      `UPDATE refresh_sessions s SET revoked_at = now()
       FROM users u
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
         AND u.id = s.user_id AND u.is_active
       RETURNING u.id AS user_id, u.role`,
      [hashToken(refreshToken)],
    );
    if (!rows[0]) throw new UnauthorizedException('Invalid refresh token');
    return this.issueTokens(rows[0].user_id, rows[0].role);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.db.query('UPDATE refresh_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [
      hashToken(refreshToken),
    ]);
  }
}
