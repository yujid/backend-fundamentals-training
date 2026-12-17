import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { parseJsonBody } from '../common/json-body.middleware.js';
import { DatabaseModule } from '../database/database.module.js';
import { SmtpModule } from '../mail/smtp.module.js';
import { AccessGuard } from './access.guard.js';
import { AuthAuditService } from './auth-audit.service.js';
import { AuthRateLimitService } from './auth-rate-limit.service.js';
import { AuthController } from './auth.controller.js';
import { AuthMiddleware } from './auth.middleware.js';
import { AuthService } from './auth.service.js';
import { LoginChallengeService } from './login-challenge.service.js';
import { SessionTokenService } from './session-token.service.js';

@Module({
  imports: [DatabaseModule, SmtpModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionTokenService,
    LoginChallengeService,
    AuthAuditService,
    AuthRateLimitService,
    AccessGuard,
  ],
  exports: [AccessGuard, AuthService, AuthAuditService],
})
export class AuthModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthMiddleware, parseJsonBody).forRoutes(AuthController);
  }
}
