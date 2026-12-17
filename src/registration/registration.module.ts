import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { appConfig, type AppConfig } from '../config.js';
import { DatabaseModule } from '../database.js';
import { createSmtpMailer, SMTP_MAILER } from '../lib/smtp-mailer.js';
import { RegistrationController } from './registration.controller.js';
import { RegistrationService } from './registration.service.js';

const RATE_LIMIT_WINDOW_MS = 60_000;

@Module({
  imports: [
    DatabaseModule,
    ThrottlerModule.forRootAsync({
      inject: [appConfig.KEY],
      useFactory: (config: AppConfig) => [
        { name: 'default', limit: config.rateLimit, ttl: RATE_LIMIT_WINDOW_MS },
        { name: 'resend', limit: 10, ttl: RATE_LIMIT_WINDOW_MS },
      ],
    }),
  ],
  controllers: [RegistrationController],
  providers: [
    RegistrationService,
    {
      provide: SMTP_MAILER,
      inject: [appConfig.KEY],
      useFactory: (config: AppConfig) => createSmtpMailer(config.smtp),
    },
  ],
})
export class RegistrationModule {}
