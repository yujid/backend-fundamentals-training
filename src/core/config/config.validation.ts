import Joi from 'joi';
import type { Config } from './config.types';

const flag = Joi.boolean().sensitive().default(false);
const method = Joi.string().valid('otp', 'magic_link').default('otp');
const positive = Joi.number()
  .integer()
  .positive()
  .max(2147483647)
  .custom((value: number, helpers) =>
    /^[0-9]+$/.test(String(helpers.original))
      ? value
      : helpers.error('any.invalid'),
  );
const port = positive.port();
const origin = Joi.string().custom((value: string, helpers) => {
  const url = URL.parse(value);
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.href !== url.origin + '/'
  ) {
    return helpers.error('any.invalid');
  }
  return url.origin;
});
const secret = Joi.string().min(32, 'utf8').pattern(/\S/).required();
const registrationKey = secret.custom((value: string, helpers) => {
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length >= 32 && bytes.toString('base64url') === value
    ? value
    : helpers.error('any.invalid');
});

export const configValidationSchema = Joi.object<Config>({
  PORT: port.required(),
  HOST: Joi.string().default('127.0.0.1'),
  NODE_ENV: Joi.string().valid('development', 'production', 'test').required(),
  COOKIE_SECRET: Joi.string().required(),
  HEALTH_CHECK_ENABLED: flag,
  THROTTLE_GLOBAL_TTL: positive.default(10000),
  THROTTLE_GLOBAL_LIMIT: positive.default(10),
  POSTGRES_HOST: Joi.string().hostname().required(),
  POSTGRES_PORT: port.required(),
  POSTGRES_USER: Joi.string().required(),
  POSTGRES_PASSWORD: Joi.string().required(),
  POSTGRES_DB: Joi.string().required(),
  POSTGRES_SYNCHRONIZE: flag,
  POSTGRES_LOGGING: flag,
  POSTGRES_MIGRATIONS_RUN: flag,

  PUBLIC_BASE_URL: origin,
  PUBLIC_API_BASE_URL: Joi.string().custom((value: string, helpers) => {
    const url = URL.parse(value);

    if (
      !url ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return helpers.error('any.invalid');
    }

    return url.href.replace(/\/+$/, '');
  }),
  PHOTO_S3_BUCKET: Joi.string()
    .trim()
    .empty('')
    .when('NODE_ENV', { is: 'production', then: Joi.required() }),
  CORS_ORIGIN: origin.empty(''),
  HTTPS_CERT_PATH: Joi.string(),
  HTTPS_KEY_PATH: Joi.string(),
  TRUST_PROXY: Joi.string(),
  REGISTRATION_EMAIL_CONFIRMATION_ENABLED: flag,
  REGISTRATION_EMAIL_CONFIRMATION_METHOD: method,
  REGISTRATION_HMAC_KEY: registrationKey,
  REGISTRATION_RATE_LIMIT: positive.default(10),
  LOGIN_EMAIL_CONFIRMATION_ENABLED: flag,
  LOGIN_EMAIL_CONFIRMATION_METHOD: method,
  JWT_ACCESS_SECRET: secret,
  JWT_REFRESH_SECRET: secret,
  LOGIN_CHALLENGE_HMAC_KEY: secret,
  AUTH_AUDIT_HMAC_KEY: secret,
  EMAIL_CHANGE_HMAC_KEY: secret,
  EMAIL_CHANGE_METHOD: method,
  JWT_ISSUER: Joi.string().trim().required(),
  JWT_AUDIENCE: Joi.string().trim().required(),
  RBAC_BOOTSTRAP_ADMIN_USER_ID: Joi.string().guid().empty(''),
  SMTP_HOST: Joi.string().default('127.0.0.1'),
  SMTP_PORT: port.default(1025),
  SMTP_FROM: Joi.string().default('no-reply@example.test'),
  SMTP_SECURE: flag,
  SMTP_REQUIRE_TLS: flag,
  SMTP_USER: Joi.string(),
  SMTP_PASSWORD: Joi.string(),
})
  .and('HTTPS_CERT_PATH', 'HTTPS_KEY_PATH')
  .and('SMTP_USER', 'SMTP_PASSWORD');

export function validateConfig(env: Record<string, unknown>): Config {
  const result = configValidationSchema.validate(env, {
    allowUnknown: true,
    abortEarly: false,
  });
  if (result.error) {
    const issues = result.error.details.map((issue) => {
      // Joi can include the rejected value in a pattern error.
      if (issue.type === 'string.pattern.base')
        return issue.path.join('.') + ' is invalid';
      return issue.message;
    });
    throw new Error('Invalid environment configuration. ' + issues.join(', '));
  }

  const { value } = result;
  const tls = value.HTTPS_CERT_PATH || value.TRUST_PROXY;
  value.PUBLIC_BASE_URL ??= new URL(
    `${tls ? 'https' : 'http'}://localhost:${value.PORT}`,
  ).origin;
  if (tls && !value.PUBLIC_BASE_URL.startsWith('https:'))
    throw new Error('PUBLIC_BASE_URL must use HTTPS');

  value.PUBLIC_API_BASE_URL ??= value.PUBLIC_BASE_URL.startsWith('https:')
    ? value.PUBLIC_BASE_URL
    : `https://localhost:${value.PORT}`;

  const keys = new Set([value.REGISTRATION_HMAC_KEY]);
  const registration = Buffer.from(value.REGISTRATION_HMAC_KEY, 'base64url');
  for (const name of [
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'LOGIN_CHALLENGE_HMAC_KEY',
    'AUTH_AUDIT_HMAC_KEY',
    'EMAIL_CHANGE_HMAC_KEY',
  ] as const) {
    const key = value[name];
    if (keys.has(key) || registration.equals(Buffer.from(key)))
      throw new Error(name + ' must use a separate key');
    keys.add(key);
  }
  return value;
}
