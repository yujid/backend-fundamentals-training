import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { DatabaseService } from './database/database.service.js';

@ApiExcludeController()
@Controller()
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get('health')
  async health() {
    await this.database.client.user.findFirst({ select: { id: true } });
    await this.database.client.loginChallenge.findFirst({ select: { id: true } });
    return { status: 'ok' };
  }
}
