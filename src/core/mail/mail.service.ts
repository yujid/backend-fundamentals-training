import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@/core/config/config.service';
import type { ConfirmationMethod } from '@/core/config/config.types';
import { SMTP_MAILER, type SendMail } from './smtp';

type ConfirmationEmail = {
  email: string;
  method: ConfirmationMethod;
  secret: string;
};

@Injectable()
export class MailService {
  constructor(
    private readonly config: ConfigService,
    @Inject(SMTP_MAILER) private readonly send: SendMail,
  ) {}

  registration({ email, method, secret }: ConfirmationEmail) {
    const text =
      method === 'otp'
        ? `Код подтверждения регистрации: ${secret}\n Действует 10 минут.`
        : `Откройте ссылку и нажмите «Подтвердить регистрацию»:\n${this.link('/auth/register/confirm', secret)}\n Ссылка действует 10 минут.`;

    return this.send({ to: email, subject: 'Подтверждение регистрации', text });
  }

  login({
    email,
    method,
    secret,
    attemptId,
  }: ConfirmationEmail & { attemptId: string }) {
    const text =
      method === 'otp'
        ? `Код подтверждения входа: ${secret}`
        : `Откройте ссылку и подтвердите вход:\n${this.link('/auth/login/confirm', attemptId + '.' + secret)}`;

    return this.send({ to: email, subject: 'Подтверждение входа', text });
  }

  emailChange({
    email,
    method,
    secret,
    userId,
    challengeId,
  }: ConfirmationEmail & { userId: string; challengeId: string }) {
    const text =
      method === 'otp'
        ? 'Код подтверждения смены email: ' + secret
        : 'Подтвердите смену email, войдя в свою учётную запись:\n' +
          this.link(
            '/users/' + userId + '/email-change/confirm',
            challengeId + '.' + secret,
          );

    return this.send({
      to: email,
      subject: 'Подтверждение смены email',
      text: text + '\nДействует 10 минут.',
    });
  }

  private link(path: string, token: string) {
    const url = new URL(path, this.config.get('PUBLIC_BASE_URL'));
    url.hash = 'token=' + token;

    return url.href;
  }
}
