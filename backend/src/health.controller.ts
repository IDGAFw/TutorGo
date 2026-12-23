import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Database } from './db/database';

@Controller('health')
export class HealthController {
  constructor(private readonly db: Database) {}

  @Get()
  async health() {
    try {
      await this.db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException({ status: 'db_unavailable' });
    }
  }
}
