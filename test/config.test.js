import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { loadConfig } from '../dist/config.js';
import { authenticationEnv } from '../testing/env.js';

const key = randomBytes(32).toString('base64url');
const validEnv = { ...authenticationEnv(), REGISTRATION_HMAC_KEY: key };

test('configuration uses local defaults with confirmation disabled', () => {
  const config = loadConfig(validEnv);

  assert.equal(config.port, 3000);
  assert.equal(config.publicBaseUrl, 'http://localhost:3000');
  assert.equal(config.corsOrigin, false);
  assert.equal(config.registration.confirmationMethod, null);
  assert.equal(config.registration.rateLimit, 10);
  assert.equal(config.registration.hmacKey.length, 32);
  assert.deepEqual(config.smtp, {
    host: '127.0.0.1',
    port: 1025,
    from: 'no-reply@example.test',
    secure: false,
    requireTLS: false,
    auth: undefined,
  });
});

test('configuration parses flags, numbers, origins and optional SMTP credentials', () => {
  const config = loadConfig({
    ...validEnv,
    REGISTRATION_EMAIL_CONFIRMATION_ENABLED: 'true',
    REGISTRATION_EMAIL_CONFIRMATION_METHOD: 'magic_link',
    REGISTRATION_RATE_LIMIT: '5',
    PORT: '3100',
    CORS_ORIGIN: 'https://app.example.test/',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_REQUIRE_TLS: 'true',
    SMTP_USER: 'mailer',
    SMTP_PASSWORD: 'local-test-password',
  });

  assert.equal(config.port, 3100);
  assert.equal(config.publicBaseUrl, 'http://localhost:3100');
  assert.equal(config.corsOrigin, 'https://app.example.test');
  assert.equal(config.registration.confirmationMethod, 'magic_link');
  assert.equal(config.registration.rateLimit, 5);
  assert.equal(config.smtp.port, 587);
  assert.equal(config.smtp.secure, false);
  assert.equal(config.smtp.requireTLS, true);
  assert.deepEqual(config.smtp.auth, { user: 'mailer', pass: 'local-test-password' });
});

for (const [name, value, reason] of [
  ['PORT', '65536', 'a value above the port range'],
  ['SMTP_PORT', '1025.0', 'a decimal value'],
  ['REGISTRATION_RATE_LIMIT', '0', 'zero'],
  ['REGISTRATION_EMAIL_CONFIRMATION_ENABLED', 'TRUE', 'an uppercase flag'],
  ['REGISTRATION_EMAIL_CONFIRMATION_METHOD', 'sms', 'an unsupported method'],
  ['PUBLIC_BASE_URL', 'https://api.example.test/path', 'an origin with a path'],
  ['CORS_ORIGIN', 'ftp://app.example.test', 'a non-HTTP protocol'],
  ['REGISTRATION_HMAC_KEY', undefined, 'a missing key'],
  ['REGISTRATION_HMAC_KEY', 'short-key', 'a short key'],
  ['REGISTRATION_HMAC_KEY', `${key}=`, 'a padded key'],
  ['SMTP_USER', 'mailer', 'a user without a password'],
  ['JWT_ACCESS_SECRET', undefined, 'a missing key'],
  ['JWT_REFRESH_SECRET', '', 'an empty key'],
  ['LOGIN_CHALLENGE_HMAC_KEY', 'short', 'a short key'],
  ['LOGIN_CHALLENGE_HMAC_KEY', key, 'the registration key reused verbatim'],
  ['AUTH_AUDIT_HMAC_KEY', validEnv.LOGIN_CHALLENGE_HMAC_KEY, 'a shared key'],
  ['JWT_ISSUER', '', 'an empty issuer'],
  ['JWT_AUDIENCE', undefined, 'a missing audience'],
]) {
  test(`configuration rejects ${name} (${reason})`, () => {
    assert.throws(() => loadConfig({ ...validEnv, [name]: value }), new RegExp(name));
  });
}

test('configuration errors identify variables without exposing bad values', () => {
  const secret = 'invalid-local-key';
  assert.throws(() => loadConfig({ ...validEnv, REGISTRATION_HMAC_KEY: secret, PORT: 'wrong' }), error => {
    assert.match(error.message, /PORT/);
    assert.match(error.message, /REGISTRATION_HMAC_KEY/);
    assert.ok(!error.message.includes(secret));
    return true;
  });
});

test('configuration uses an HTTPS public origin with a trusted proxy', () => {
  const env = { ...validEnv, TRUST_PROXY: 'loopback' };
  assert.equal(loadConfig(env).publicBaseUrl, 'https://localhost:3000');
  assert.throws(() => loadConfig({ ...env, PUBLIC_BASE_URL: 'http://api.example.test' }), /PUBLIC_BASE_URL/);
});
