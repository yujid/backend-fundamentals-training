import { getConfigToken } from '@nestjs/config';
import { z } from 'zod';
import { databaseUrl } from './database/database-url.js';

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

const authSecret = z.string()
  .refine(value => value.trim().length > 0 && Buffer.byteLength(value) >= 32, 'Must contain at least 32 bytes')
  .transform(value => Buffer.from(value));

const authKeys = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'LOGIN_CHALLENGE_HMAC_KEY', 'AUTH_AUDIT_HMAC_KEY'] as const;

const envSchema = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: positiveInteger(3000, 65_535),
  DATABASE_PATH: z.string().optional(),
  PUBLIC_BASE_URL: httpOrigin.optional(),
  CORS_ORIGIN: z.preprocess(value => value === '' ? undefined : value, httpOrigin.optional()),
  HTTPS_CERT_PATH: z.string().min(1).optional(),
  HTTPS_KEY_PATH: z.string().min(1).optional(),
  TRUST_PROXY: z.string().min(1).optional(),
  REGISTRATION_EMAIL_CONFIRMATION_ENABLED: flag,
  REGISTRATION_EMAIL_CONFIRMATION_METHOD: z.enum(['otp', 'magic_link']).default('otp'),
  REGISTRATION_HMAC_KEY: hmacKey,
  REGISTRATION_RATE_LIMIT: positiveInteger(10),
  LOGIN_EMAIL_CONFIRMATION_ENABLED: flag,
  LOGIN_EMAIL_CONFIRMATION_METHOD: z.enum(['otp', 'magic_link']).default('otp'),
  JWT_ACCESS_SECRET: authSecret,
  JWT_REFRESH_SECRET: authSecret,
  LOGIN_CHALLENGE_HMAC_KEY: authSecret,
  AUTH_AUDIT_HMAC_KEY: authSecret,
  JWT_ISSUER: z.string().trim().min(1),
  JWT_AUDIENCE: z.string().trim().min(1),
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
).refine(
  ({ HTTPS_CERT_PATH, HTTPS_KEY_PATH }) => Boolean(HTTPS_CERT_PATH) === Boolean(HTTPS_KEY_PATH),
  { path: ['HTTPS_CERT_PATH'], message: 'HTTPS_CERT_PATH and HTTPS_KEY_PATH must be provided together' },
).refine(
  ({ HTTPS_CERT_PATH, TRUST_PROXY, PUBLIC_BASE_URL }) =>
    !(HTTPS_CERT_PATH || TRUST_PROXY) || !PUBLIC_BASE_URL || PUBLIC_BASE_URL.startsWith('https:'),
  { path: ['PUBLIC_BASE_URL'], message: 'Must use HTTPS when TLS or a trusted proxy is configured' },
).superRefine((env, context) => {
  const registrationKey = env.REGISTRATION_HMAC_KEY;
  const keys = new Set([registrationKey.toString('hex')]);
  for (const name of authKeys) {
    const key = env[name].toString('hex');
    if (keys.has(key) || env[name].toString() === registrationKey.toString('base64url')) {
      context.addIssue({ code: 'custom', path: [name], message: 'Must use a separate key' });
    }
    keys.add(key);
  }
});

export function loadConfig(env = process.env) {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration. ${issues.join('. ')}`);
  }

  const values = result.data;
  const https = values.HTTPS_CERT_PATH && values.HTTPS_KEY_PATH
    ? { certPath: values.HTTPS_CERT_PATH, keyPath: values.HTTPS_KEY_PATH } : undefined;
  return {
    host: values.HOST,
    port: values.PORT,
    databaseUrl: databaseUrl(values.DATABASE_PATH),
    publicBaseUrl: values.PUBLIC_BASE_URL ?? new URL(`${https || values.TRUST_PROXY ? 'https' : 'http'}://localhost:${values.PORT}`).origin,
    corsOrigin: values.CORS_ORIGIN ?? false,
    https,
    trustProxy: values.TRUST_PROXY,
    registration: {
      confirmationMethod: values.REGISTRATION_EMAIL_CONFIRMATION_ENABLED ? values.REGISTRATION_EMAIL_CONFIRMATION_METHOD : null,
      hmacKey: values.REGISTRATION_HMAC_KEY,
      rateLimit: values.REGISTRATION_RATE_LIMIT,
    },
    authentication: {
      confirmationMethod: values.LOGIN_EMAIL_CONFIRMATION_ENABLED ? values.LOGIN_EMAIL_CONFIRMATION_METHOD : null,
      accessSecret: values.JWT_ACCESS_SECRET,
      refreshSecret: values.JWT_REFRESH_SECRET,
      challengeKey: values.LOGIN_CHALLENGE_HMAC_KEY,
      auditKey: values.AUTH_AUDIT_HMAC_KEY,
      issuer: values.JWT_ISSUER,
      audience: values.JWT_AUDIENCE,
    },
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

export const APP_CONFIG = getConfigToken('app');
export type AppConfig = ReturnType<typeof loadConfig>;
