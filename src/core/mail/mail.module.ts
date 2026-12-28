import { Module } from '@nestjs/common';
import { ConfigService } from '@/core/config/config.service';
import { MailService } from './mail.service';
import { createSmtpMailer, SMTP_MAILER } from './smtp';

@Module({
  providers: [
    MailService,
    {
      provide: SMTP_MAILER,
      inject: [ConfigService],
      useFactory: createSmtpMailer,
    },
  ],
  exports: [MailService],
})
export class MailModule {}
