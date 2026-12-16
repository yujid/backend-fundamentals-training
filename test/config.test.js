import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { loadConfig } from '../dist/config.js';

const key = randomBytes(32).toString('base64url');

test('configuration uses local defaults with confirmation disabled', () => {
  const config = loadConfig({ REGISTRATION_HMAC_KEY: key });

  assert.equal(config.port, 3000);
  assert.equal(config.publicBaseUrl, 'http://localhost:3000');
  assert.equal(config.corsOrigin, false);
  assert.equal(config.confirmationMethod, null);
  assert.equal(config.rateLimit, 10);
  assert.equal(config.hmacKey.length, 32);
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
    REGISTRATION_HMAC_KEY: key,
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
  assert.equal(config.confirmationMethod, 'magic_link');
  assert.equal(config.rateLimit, 5);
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
]) {
  test(`configuration rejects ${name} (${reason})`, () => {
    assert.throws(() => loadConfig({ REGISTRATION_HMAC_KEY: key, [name]: value }), new RegExp(name));
  });
}

test('configuration errors identify variables without exposing bad values', () => {
  const secret = 'invalid-local-key';
  assert.throws(() => loadConfig({ REGISTRATION_HMAC_KEY: secret, PORT: 'wrong' }), error => {
    assert.match(error.message, /PORT/);
    assert.match(error.message, /REGISTRATION_HMAC_KEY/);
    assert.ok(!error.message.includes(secret));
    return true;
  });
});
