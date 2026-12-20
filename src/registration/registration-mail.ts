import type { SendMail } from '../mail/smtp.module.js';
import { confirm } from './registration.api.js';
import type { ConfirmationMethod } from './registration.dto.js';

export type ConfirmationEmail = { email: string; method: ConfirmationMethod; secret: string };

function confirmationText({ method, secret }: ConfirmationEmail, publicBaseUrl: string) {
  if (method === 'otp') return `Код подтверждения регистрации: ${secret}\n Действует 10 минут.`;

  const link = new URL(confirm.path, publicBaseUrl);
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
