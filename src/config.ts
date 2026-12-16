import { registerAs } from '@nestjs/config';
import { z } from 'zod';
import { databaseUrl } from './lib/database-url.js';

function positiveInteger(fallback: number, max = 2_147_483_647) {
  return z.string().regex(/^\d+$/).transform(Number).pipe(z.int().min(1).max(max)).prefault(String(fallback));
}

const flag = z.stringbool({ truthy: ['true'], falsy: ['false'], case: 'sensitive' }).prefault('false');

const httpOrigin = z.string().transform((value, context) => {
  const url = URL.parse(value);
  if (url && ['http:', 'https:'].includes(url.protocol) && url.href === `${url.origin}/`) {
    return url.origin;
  }
  context.addIssue({ code: 'custom', message: 'Must be an HTTP(S) origin' });
  return z.NEVER;
});

const hmacKey = z.string().transform((value, context) => {
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length >= 32 && decoded.toString('base64url') === value) return decoded;
  context.addIssue({ code: 'custom', message: 'Must contain at least 32 bytes encoded as base64url' });
  return z.NEVER;
});

const envSchema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: positiveInteger(3000, 65_535),
  DATABASE_PATH: z.string().optional(),
  PUBLIC_BASE_URL: httpOrigin.optional(),
  CORS_ORIGIN: z.preprocess(value => value === '' ? undefined : value, httpOrigin.optional()),
  REGISTRATION_EMAIL_CONFIRMATION_ENABLED: flag,
  REGISTRATION_EMAIL_CONFIRMATION_METHOD: z.enum(['otp', 'magic_link']).default('otp'),
  REGISTRATION_HMAC_KEY: hmacKey,
  REGISTRATION_RATE_LIMIT: positiveInteger(10),
  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: positiveInteger(1025, 65_535),
  SMTP_FROM: z.string().default('no-reply@example.test'),
  SMTP_SECURE: flag,
  SMTP_REQUIRE_TLS: flag,
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
}).refine(
  ({ SMTP_USER, SMTP_PASSWORD }) => Boolean(SMTP_USER) === Boolean(SMTP_PASSWORD),
  { path: ['SMTP_USER'], message: 'SMTP_USER and SMTP_PASSWORD must be provided together' },
);

export function loadConfig(env = process.env) {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration. ${issues.join('. ')}`);
  }

  const values = result.data;
  return {
    host: values.HOST,
    port: values.PORT,
    databaseUrl: databaseUrl(values.DATABASE_PATH),
    publicBaseUrl: values.PUBLIC_BASE_URL ?? new URL(`http://localhost:${values.PORT}`).origin,
    corsOrigin: values.CORS_ORIGIN ?? false,
    confirmationMethod: values.REGISTRATION_EMAIL_CONFIRMATION_ENABLED ? values.REGISTRATION_EMAIL_CONFIRMATION_METHOD : null,
    hmacKey: values.REGISTRATION_HMAC_KEY,
    rateLimit: values.REGISTRATION_RATE_LIMIT,
    smtp: {
      host: values.SMTP_HOST,
      port: values.SMTP_PORT,
      from: values.SMTP_FROM,
      secure: values.SMTP_SECURE,
      requireTLS: values.SMTP_REQUIRE_TLS,
      auth: values.SMTP_USER && values.SMTP_PASSWORD
        ? { user: values.SMTP_USER, pass: values.SMTP_PASSWORD }
        : undefined,
    },
  };
}

export const appConfig = registerAs('app', () => loadConfig());
export type AppConfig = ReturnType<typeof loadConfig>;
