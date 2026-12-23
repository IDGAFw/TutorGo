import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Database } from '../db/database';
import { AuthUser } from '../common/auth.types';

/**
 * Verifies the access token and re-checks the account in the database on every request,
 * so a deactivated user loses access immediately (FR-17, T-17).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly db: Database) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header: string | undefined = req.headers['authorization'];
    if (!header || !header.startsWith('Bearer ')) throw new UnauthorizedException('Missing bearer token');
    let payload: { sub: string };
    try {
      payload = await this.jwt.verifyAsync(header.slice(7));
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    const { rows } = await this.db.query(
      'SELECT id, email, role, full_name, is_active FROM users WHERE id = $1',
      [payload.sub],
    );
    const row = rows[0];
    if (!row || !row.is_active) throw new UnauthorizedException('Account is not active');
    const user: AuthUser = { id: row.id, email: row.email, role: row.role, fullName: row.full_name };
    req.user = user;
    return true;
  }
}
