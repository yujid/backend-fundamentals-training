import { Injectable } from '@nestjs/common';
import {
  HealthCheckService,
  HealthIndicatorService,
  type HealthCheckResult,
} from '@nestjs/terminus';
import { DataSource } from 'typeorm';

@Injectable()
export class HealthService {
  constructor(
    private readonly healthCheckService: HealthCheckService,
    private readonly indicators: HealthIndicatorService,
    private readonly db: DataSource,
  ) {}

  getEmptyResponse(): HealthCheckResult {
    return { status: 'ok', details: {} };
  }

  checkHealth() {
    return this.healthCheckService.check([
      async () => {
        const postgres = this.indicators.check('postgres');
        try {
          await this.db.query(
            `SELECT users.display_name, users.photo_key, users.created_at, users.updated_at
             FROM users, registration_challenges, login_challenges,
                  email_change_challenges, storage_cleanup_jobs LIMIT 0`,
          );
          return postgres.up();
        } catch {
          return postgres.down();
        }
      },
    ]);
  }
}
