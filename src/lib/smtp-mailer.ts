import nodemailer from 'nodemailer';
import type { AppConfig } from '../config.js';

export const SMTP_MAILER = Symbol('SMTP_MAILER');
export type SendMail = (message: { to: string; subject: string; text: string }) => Promise<void>;

export function createSmtpMailer(config: AppConfig['smtp']): SendMail {
  const { from, ...smtp } = config;
  const transport = nodemailer.createTransport({
    ...smtp,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  });

  return async function sendMail(message) {
    const result = await transport.sendMail({ from, ...message });
    if (result.accepted.length === 0) throw new Error('SMTP did not accept the recipient');
  };
}
