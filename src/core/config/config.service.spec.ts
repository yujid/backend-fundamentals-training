import { randomBytes } from 'node:crypto';
import { ConfigService as NestConfigService } from '@nestjs/config';
import { ConfigService } from './config.service';
import type { Config } from './config.types';
import { validateConfig } from './config.validation';

const key = () => randomBytes(32).toString('base64url');
const env = {
  PORT: '3007',
  NODE_ENV: 'test',
  COOKIE_SECRET: key(),
  POSTGRES_HOST: 'localhost',
  POSTGRES_PORT: '5432',
  POSTGRES_USER: 'postgres',
  POSTGRES_PASSWORD: 'postgres',
  POSTGRES_DB: 'test',
  JWT_ISSUER: 'issuer',
  JWT_AUDIENCE: 'audience',
  JWT_ACCESS_SECRET: key(),
  JWT_REFRESH_SECRET: key(),
  REGISTRATION_HMAC_KEY: key(),
  LOGIN_CHALLENGE_HMAC_KEY: key(),
  AUTH_AUDIT_HMAC_KEY: key(),
  EMAIL_CHANGE_HMAC_KEY: key(),
};
function load(overrides: Record<string, string> = {}) {
  const values = validateConfig({ ...env, ...overrides });
  return new ConfigService(new NestConfigService<Config, true>(values));
}

it('uses local defaults with confirmation and schema synchronization disabled', () => {
  const config = load();
  expect(config.get('PORT')).toBe(3007);
  expect(config.get('PUBLIC_BASE_URL')).toBe('http://localhost:3007');
  expect(config.get('POSTGRES_SYNCHRONIZE')).toBe(false);
  expect(config.get('REGISTRATION_RATE_LIMIT')).toBe(10);
  expect(config.loginMethod).toBeNull();
  expect(config.registrationMethod).toBeNull();
  expect(config.get('SMTP_PORT')).toBe(1025);
});
it('parses confirmations independently, with numeric limits, origins and optional SMTP credentials', () => {
  const config = load({
    REGISTRATION_EMAIL_CONFIRMATION_ENABLED: 'true',
    REGISTRATION_EMAIL_CONFIRMATION_METHOD: 'magic_link',
    REGISTRATION_RATE_LIMIT: '5',
    CORS_ORIGIN: 'https://app.example.test/',
    SMTP_PORT: '587',
    SMTP_REQUIRE_TLS: 'true',
    SMTP_USER: 'mailer',
    SMTP_PASSWORD: 'local-test-password',
  });
  expect(config.registrationMethod).toBe('magic_link');
  expect(config.loginMethod).toBeNull();
  expect(config.get('REGISTRATION_RATE_LIMIT')).toBe(5);
  expect(config.get('CORS_ORIGIN')).toBe('https://app.example.test');
  expect(config.get('SMTP_PORT')).toBe(587);
  expect(config.get('SMTP_REQUIRE_TLS')).toBe(true);
  expect(config.get('SMTP_USER')).toBe('mailer');
});
it.each([
  ['PORT', '65536'],
  ['SMTP_PORT', '1025.0'],
  ['REGISTRATION_RATE_LIMIT', '0'],
  ['REGISTRATION_EMAIL_CONFIRMATION_ENABLED', 'TRUE'],
  ['REGISTRATION_EMAIL_CONFIRMATION_METHOD', 'sms'],
  ['PUBLIC_BASE_URL', 'https://api.example.test/path'],
  ['CORS_ORIGIN', 'ftp://app.example.test'],
  ['PUBLIC_API_BASE_URL', 'http://api.example.test'],
  ['PUBLIC_API_BASE_URL', 'https://api.example.test/?q=1'],
  ['PUBLIC_API_BASE_URL', 'https://user:pass@api.example.test'],
  ['REGISTRATION_HMAC_KEY', undefined],
  ['REGISTRATION_HMAC_KEY', 'short-key'],
  ['REGISTRATION_HMAC_KEY', env.REGISTRATION_HMAC_KEY + '='],
  ['SMTP_USER', 'mailer'],
  ['HTTPS_CERT_PATH', 'cert.pem'],
  ['JWT_ACCESS_SECRET', undefined],
  ['JWT_REFRESH_SECRET', ''],
  ['LOGIN_CHALLENGE_HMAC_KEY', 'short'],
  ['LOGIN_CHALLENGE_HMAC_KEY', env.REGISTRATION_HMAC_KEY],
  ['AUTH_AUDIT_HMAC_KEY', env.LOGIN_CHALLENGE_HMAC_KEY],
  ['EMAIL_CHANGE_HMAC_KEY', undefined],
  ['EMAIL_CHANGE_HMAC_KEY', 'short'],
  ['EMAIL_CHANGE_HMAC_KEY', env.LOGIN_CHALLENGE_HMAC_KEY],
  ['EMAIL_CHANGE_METHOD', 'sms'],
  ['RBAC_BOOTSTRAP_ADMIN_USER_ID', 'invalid'],
  ['JWT_ISSUER', ''],
  ['JWT_AUDIENCE', undefined],
] as const)('rejects invalid %s (case %#)', (name, value) => {
  expect(() => validateConfig({ ...env, [name]: value })).toThrow(name);
});
it('requires object storage in production', () => {
  expect(() => load({ NODE_ENV: 'production' })).toThrow('PHOTO_S3_BUCKET');
});

it('reports invalid field names without leaking input values', () => {
  const check = () =>
    load({ REGISTRATION_HMAC_KEY: 'invalid-local-key', PORT: 'wrong' });
  expect(check).toThrow('PORT');
  expect(check).toThrow('REGISTRATION_HMAC_KEY');
  expect(check).not.toThrow('invalid-local-key');
});
it('requires HTTPS with a trusted proxy', () => {
  expect(load({ TRUST_PROXY: 'loopback' }).get('PUBLIC_BASE_URL')).toBe(
    'https://localhost:3007',
  );
  expect(() =>
    load({
      TRUST_PROXY: 'loopback',
      PUBLIC_BASE_URL: 'http://api.example.test',
    }),
  ).toThrow('PUBLIC_BASE_URL');
});
