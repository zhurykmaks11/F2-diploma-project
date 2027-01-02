import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '@f2/common';
import type { DataSource } from 'typeorm';
import { DATA_SOURCE } from './tokens.js';

/** SRS-NFR-REL-04: live — процес працює; ready — доступна identity_db. */
@Public()
@Controller('health')
export class HealthController {
  constructor(@Inject(DATA_SOURCE) private readonly dataSource: DataSource) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    try {
      await this.dataSource.query('SELECT 1');
      return { status: 'ok', checks: { database: 'up' } };
    } catch {
      throw new ServiceUnavailableException('Database is unavailable');
    }
  }
}
