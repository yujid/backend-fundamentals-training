import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { AuthorizationModule } from '@/modules/authorization/authorization.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [TerminusModule, AuthorizationModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
