import type { SendMail } from '../lib/smtp-mailer.js';
import type { ConfirmationMethod } from './dto.js';

export type ConfirmationEmail = { email: string; method: ConfirmationMethod; secret: string };

function confirmationText({ method, secret }: ConfirmationEmail, publicBaseUrl: string) {
  if (method === 'otp') return `Код подтверждения регистрации: ${secret}\n Действует 10 минут.`;

  const link = new URL('/auth/register/confirm', publicBaseUrl);
  link.hash = `token=${secret}`;
  return `Откройте ссылку и нажмите «Подтвердить регистрацию»:\n${link.href}\n Ссылка действует 10 минут.`;
}

export function createRegistrationMailer(sendMail: SendMail, publicBaseUrl: string) {
  return function sendConfirmation(challenge: ConfirmationEmail) {
    return sendMail({
      to: challenge.email,
      subject: 'Подтверждение регистрации',
      text: confirmationText(challenge, publicBaseUrl),
    });
  };
}
