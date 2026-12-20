import { Module } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { ConfigService } from '@/core/config/config.service';

export const SMTP_MAILER = Symbol('SMTP_MAILER');
export type SendMail = (message: {
  to: string;
  subject: string;
  text: string;
}) => Promise<void>;

function createSmtpMailer(config: ConfigService): SendMail {
  const user = config.get('SMTP_USER');
  const transport = nodemailer.createTransport({
    host: config.get('SMTP_HOST'),
    port: config.get('SMTP_PORT'),
    secure: config.get('SMTP_SECURE'),
    requireTLS: config.get('SMTP_REQUIRE_TLS'),
    auth: user ? { user, pass: config.get('SMTP_PASSWORD') } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  });
  return async function sendMail(message) {
    const result = await transport.sendMail({
      from: config.get('SMTP_FROM'),
      ...message,
    });
    if (!result.accepted.length)
      throw new Error('SMTP did not accept the recipient');
  };
}

@Module({
  providers: [
    {
      provide: SMTP_MAILER,
      inject: [ConfigService],
      useFactory: createSmtpMailer,
    },
  ],
  exports: [SMTP_MAILER],
})
export class SmtpModule {}
