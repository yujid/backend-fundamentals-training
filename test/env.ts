import { randomBytes } from 'node:crypto';

const secret = () => randomBytes(32).toString('base64url');

delete process.env.HTTPS_CERT_PATH;
delete process.env.HTTPS_KEY_PATH;
delete process.env.PHOTO_S3_BUCKET;
delete process.env.PUBLIC_API_BASE_URL;
delete process.env.SMTP_USER;
delete process.env.SMTP_PASSWORD;
Object.assign(process.env, {
  NODE_ENV: 'test',
  PORT: '3007',
  HEALTH_CHECK_ENABLED: 'true',
  POSTGRES_HOST: process.env.POSTGRES_HOST ?? '127.0.0.1',
  POSTGRES_PORT: process.env.POSTGRES_PORT ?? '5432',
  POSTGRES_USER: process.env.POSTGRES_USER ?? 'postgres',
  POSTGRES_PASSWORD: process.env.POSTGRES_PASSWORD ?? 'postgres',
  POSTGRES_DB: 'test_only',
  POSTGRES_MIGRATIONS_RUN: 'true',
  POSTGRES_LOGGING: 'false',
  POSTGRES_SYNCHRONIZE: 'false',
  TRUST_PROXY: 'loopback',
  PUBLIC_BASE_URL: 'https://api.example.test',
  CORS_ORIGIN: '',
  COOKIE_SECRET: secret(),
  JWT_ACCESS_SECRET: secret(),
  JWT_REFRESH_SECRET: secret(),
  LOGIN_CHALLENGE_HMAC_KEY: secret(),
  AUTH_AUDIT_HMAC_KEY: secret(),
  EMAIL_CHANGE_HMAC_KEY: secret(),
  REGISTRATION_HMAC_KEY: secret(),
  JWT_ISSUER: 'test-issuer',
  JWT_AUDIENCE: 'test-audience',
  LOGIN_EMAIL_CONFIRMATION_ENABLED: 'false',
  REGISTRATION_EMAIL_CONFIRMATION_ENABLED: 'false',
  REGISTRATION_RATE_LIMIT: '10',
});
