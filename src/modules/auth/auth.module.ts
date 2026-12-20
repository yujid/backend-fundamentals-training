import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SmtpModule } from '@/core/mail/smtp.module';
import { UsersModule } from '@/modules/users/users.module';
import { AccessGuard } from './access.guard';
import { AuthAuditService } from './auth-audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginChallenge } from './login-challenge.entity';
import { LoginChallengeService } from './login-challenge.service';
import { SessionTokenService } from './session-token.service';

@Module({
  imports: [
    UsersModule,
    TypeOrmModule.forFeature([LoginChallenge]),
    SmtpModule,
  ],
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
export class AuthModule {}
