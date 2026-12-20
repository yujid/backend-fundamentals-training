import { Controller, Get } from '@nestjs/common';
import { HealthCheck } from '@nestjs/terminus';
import { ConfigService } from '@/core/config/config.service';
import { Access } from '@/core/http/access.decorator';
import { AuthorizationService } from '@/modules/authorization/authorization.service';
import { HealthService } from './health.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly healthService: HealthService,
    private readonly configService: ConfigService,
    private readonly authorization: AuthorizationService,
  ) {}

  @Get()
  @Access({ public: true })
  @HealthCheck()
  async check() {
    const healthCheckEnabled = this.configService.get('HEALTH_CHECK_ENABLED');

    if (!healthCheckEnabled) {
      return this.healthService.getEmptyResponse();
    }

    return this.healthService.checkHealth();
  }

  @Get('ready')
  @Access({ public: true })
  @HealthCheck()
  async ready() {
    await this.authorization.checkReadiness();
    await this.healthService.checkHealth();

    return { status: 'ok' };
  }
}
