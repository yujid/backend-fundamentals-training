import type { ConfirmationMethod } from '@/core/config/config.types';

export type ConfirmationEmail = {
  email: string;
  method: ConfirmationMethod;
  secret: string;
};

export function confirmationText(
  { method, secret }: ConfirmationEmail,
  publicBaseUrl: string,
) {
  if (method === 'otp')
    return `Код подтверждения регистрации: ${secret}\n Действует 10 минут.`;

  const link = new URL('/auth/register/confirm', publicBaseUrl);
  link.hash = `token=${secret}`;
  return `Откройте ссылку и нажмите «Подтвердить регистрацию»:\n${link.href}\n Ссылка действует 10 минут.`;
}
