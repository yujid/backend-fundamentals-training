import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '@/core/audit/audit.module';
import { MailModule } from '@/core/mail/mail.module';
import { UsersModule } from '@/modules/users/users.module';
import { AuthController } from './auth.controller';
import { LoginChallenge } from './entities/login-challenge.entity';
import { AuthenticationService } from './services/authentication.service';
import { LoginChallengeService } from './services/login-challenge.service';
import { LoginRateLimitService } from './services/login-rate-limit.service';
import { SessionTokenService } from './services/session-token.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([LoginChallenge]),
    AuditModule,
    MailModule,
    UsersModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthenticationService,
    LoginChallengeService,
    LoginRateLimitService,
    SessionTokenService,
  ],
  exports: [AuthenticationService],
})
export class AuthenticationModule {}
