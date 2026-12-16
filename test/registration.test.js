import 'reflect-metadata';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { Test } from '@nestjs/testing';
import argon2 from 'argon2';
import { AppModule } from '../dist/app.module.js';
import { appConfig, loadConfig } from '../dist/config.js';
import { configureApp } from '../dist/configure-app.js';
import { DatabaseService } from '../dist/database.js';
import { SMTP_MAILER } from '../dist/lib/smtp-mailer.js';

const directory = await mkdtemp(join(tmpdir(), 'registration-tests-'));
const template = join(directory, 'template.sqlite');
const password = '  пароль12  ';

before(async () => {
  const run = promisify(execFile);
  const npmPath = process.env.npm_execpath;
  const args = ['run', 'db:migrate'];
  await run(npmPath ? process.execPath : 'npm', npmPath ? [npmPath, ...args] : args, {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, DATABASE_PATH: template },
  });
});

after(() => rm(directory, { recursive: true, force: true }));

async function startApplication(context, { method, rateLimit } = {}) {
  const database = join(directory, `${randomUUID()}.sqlite`);
  await copyFile(template, database);
  const config = loadConfig({
    DATABASE_PATH: database,
    PUBLIC_BASE_URL: 'https://api.example.test',
    REGISTRATION_HMAC_KEY: randomBytes(32).toString('base64url'),
    REGISTRATION_EMAIL_CONFIRMATION_ENABLED: method ? 'true' : 'false',
    REGISTRATION_EMAIL_CONFIRMATION_METHOD: method,
    REGISTRATION_RATE_LIMIT: rateLimit,
  });

  const mailbox = [];
  const sendMail = context.mock.fn(async message => { mailbox.push(message); });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(appConfig.KEY).useValue(config)
    .overrideProvider(SMTP_MAILER).useValue(sendMail)
    .compile();
  const app = module.createNestApplication({ bodyParser: false, logger: false, forceCloseConnections: true });
  context.after(() => app.close());
  configureApp(app, config);
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();

  async function request(path, payload) {
    const response = await fetch(`${url}${path}`, {
      ...(payload === undefined ? {} : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
      signal: AbortSignal.timeout(5000),
    });
    const contentType = response.headers.get('content-type');
    const body = contentType?.startsWith('application/json') ? await response.json() : await response.text();
    return { status: response.status, headers: response.headers, body };
  }

  return {
    database: app.get(DatabaseService).client,
    mailbox,
    sendMail,
    register: (email, value = password) => request('/auth/register', { email, password: value }),
    confirm: payload => request('/auth/register/confirm', payload),
    resend: email => request('/auth/register/resend', { email }),
    request,
  };
}

function readOtp(message) {
  const match = /\b([0-9]{6})\b/.exec(message.text);
  assert.ok(match, 'Expected a six-digit OTP in the email');
  return match[1];
}

function readMagicLink(message) {
  const link = message.text.split('\n').find(line => line.startsWith('https://api.example.test/'));
  assert.ok(link, 'Expected a confirmation URL in the email');
  return new URL(link);
}

function wrongCode(code) {
  return code === '000000' ? '000001' : '000000';
}

function assertChallenge(response, method) {
  assert.equal(response.status, 202);
  assert.match(response.body.attemptId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(response.body, {
    confirmationRequired: true,
    method,
    attemptId: response.body.attemptId,
    expiresInSeconds: 600,
    resendAfterSeconds: 60,
  });
  assert.equal(response.headers.get('set-cookie'), null);
}

test('health and OpenAPI expose the registration API from the running app', async context => {
  const api = await startApplication(context);
  const health = await api.request('/health');
  assert.equal(health.status, 200);
  assert.deepEqual(health.body, { status: 'ok' });

  const openApi = await api.request('/openapi.json');
  assert.equal(openApi.status, 200);
  assert.equal(openApi.body.openapi, '3.1.0');
  const schema = openApi.body.paths['/auth/register/confirm'].post.requestBody.content['application/json'].schema;
  assert.equal(schema.oneOf.length, 2);
});

test('registration activates the user, normalizes email and preserves the exact password', async context => {
  const api = await startApplication(context);
  const created = await api.register('  USER+tag@Example.COM  ');
  const another = await api.register('user@example.com');

  assert.equal(created.status, 201);
  assert.deepEqual(created.body, { id: created.body.id, email: 'user+tag@example.com', status: 'active' });
  assert.equal(created.headers.get('set-cookie'), null);
  assert.equal(another.status, 201);
  const resend = await api.resend(created.body.email);
  assert.equal(resend.status, 400);
  assert.deepEqual(resend.body, { code: 'invalid_confirmation' });
  assert.equal(api.mailbox.length, 0);

  const firstUser = await api.database.user.findUniqueOrThrow({ where: { id: created.body.id } });
  const secondUser = await api.database.user.findUniqueOrThrow({ where: { id: another.body.id } });
  assert.ok(firstUser.passwordHash.startsWith('$argon2id$'));
  assert.ok(firstUser.passwordHash !== secondUser.passwordHash);
  assert.ok(await argon2.verify(firstUser.passwordHash, password));
  assert.equal(await argon2.verify(firstUser.passwordHash, password.trim()), false);
});

test('only one concurrent registration succeeds for the same normalized email', async context => {
  const api = await startApplication(context);
  const outcomes = await Promise.all([
    api.register('  user@Example.com '),
    api.register('USER@example.com'),
  ]);

  assert.deepEqual(outcomes.map(result => result.status).sort(), [201, 409]);
  assert.deepEqual(outcomes.find(result => result.status === 409).body, { code: 'email_already_registered' });
  assert.equal(await api.database.user.count(), 1);
});

test('validation rejects bad input and applies the configured registration rate limit', async context => {
  const api = await startApplication(context, { rateLimit: '4' });
  for (const [email, value] of [
    ['invalid-email', password],
    ['valid@example.com', 'short1'],
    ['valid@example.com', 'a1'.repeat(65)],
    ['valid@example.com', 12345678],
  ]) {
    const response = await api.register(email, value);
    assert.equal(response.status, 400);
    assert.deepEqual(response.body, { code: 'invalid_request' });
  }

  const throttled = await api.register('valid@example.com');
  assert.equal(throttled.status, 429);
  assert.equal(throttled.body.code, 'rate_limit_exceeded');
  assert.ok(Number(throttled.headers.get('retry-after')) > 0);
  assert.equal(await api.database.user.count(), 0);
});

test('OTP accepts a correct fifth input and rejects reuse', async context => {
  const api = await startApplication(context, { method: 'otp' });
  const email = 'fifth@example.com';
  const registration = await api.register(email);
  assertChallenge(registration, 'otp');
  const { attemptId } = registration.body;
  const code = readOtp(api.mailbox[0]);

  const malformed = await api.confirm({ attemptId, code: Number(code) });
  assert.equal(malformed.status, 400);
  assert.deepEqual(malformed.body, { code: 'invalid_confirmation' });

  for (const attempt of [1, 2, 3, 4]) {
    const response = await api.confirm({ attemptId, code: wrongCode(code) });
    assert.equal(response.status, 400, `Wrong input ${attempt}`);
  }

  const confirmed = await api.confirm({ attemptId, code });
  assert.equal(confirmed.status, 200);
  assert.deepEqual(confirmed.body, { id: confirmed.body.id, email, status: 'active' });
  assert.equal(confirmed.headers.get('set-cookie'), null);
  assert.equal((await api.confirm({ attemptId, code })).status, 400);
});

test('a wrong fifth OTP consumes the attempt and the next input receives 429', async context => {
  const api = await startApplication(context, { method: 'otp' });
  const email = 'exhaustion@example.com';
  const registration = await api.register(email);
  assertChallenge(registration, 'otp');
  const { attemptId } = registration.body;
  const code = readOtp(api.mailbox[0]);

  for (const attempt of [1, 2, 3, 4, 5]) {
    const response = await api.confirm({ attemptId, code: wrongCode(code) });
    assert.equal(response.status, 400, `Wrong input ${attempt}`);
    assert.deepEqual(response.body, { code: 'invalid_confirmation' });
  }

  const rejected = await api.confirm({ attemptId, code });
  assert.equal(rejected.status, 429);
  assert.deepEqual(rejected.body, { code: 'otp_attempts_exhausted' });
  const stored = await api.database.registrationChallenge.findUniqueOrThrow({ where: { id: attemptId }, include: { user: true } });
  assert.equal(stored.attempts, 5);
  assert.ok(stored.consumedAt !== null);
  assert.equal(stored.user.status, 'pending');
});

test('resend enforces cooldown and replaces the expired OTP with a fresh attempt state', async context => {
  const api = await startApplication(context, { method: 'otp' });
  const email = 'resend@example.com';
  const registration = await api.register(email);
  assertChallenge(registration, 'otp');
  const { attemptId } = registration.body;
  const code = readOtp(api.mailbox[0]);
  const early = await api.resend(email);
  assert.equal(early.status, 429);
  assert.equal(early.body.code, 'resend_too_soon');
  assert.ok(Number(early.headers.get('retry-after')) > 0);
  assert.equal(api.mailbox.length, 1);

  const expiredAt = BigInt(Date.now() - 601_000);
  await api.database.registrationChallenge.update({ where: { id: attemptId }, data: { lastSentAt: expiredAt, attempts: 2 } });
  assert.equal((await api.confirm({ attemptId, code })).status, 400);
  const expired = await api.database.registrationChallenge.findUniqueOrThrow({ where: { id: attemptId } });
  assert.equal(expired.attempts, 2);

  const resent = await api.resend('  RESEND@Example.COM  ');
  assertChallenge(resent, 'otp');
  const freshCode = readOtp(api.mailbox[1]);
  assert.equal(resent.body.attemptId, attemptId);
  assert.notEqual(freshCode, code);
  const fresh = await api.database.registrationChallenge.findUniqueOrThrow({ where: { id: attemptId } });
  assert.equal(fresh.attempts, 0);
  assert.ok(fresh.lastSentAt > expiredAt);
  assert.equal((await api.confirm({ attemptId, code })).status, 400);
  assert.equal((await api.confirm({ attemptId, code: freshCode })).status, 200);
});

test('opening a magic link preserves pending status and only one POST of the latest link can activate it', async context => {
  const api = await startApplication(context, { method: 'magic_link' });
  const email = 'link@example.com';
  const registration = await api.register(email);
  assertChallenge(registration, 'magic_link');
  const link = readMagicLink(api.mailbox[0]);
  const token = new URLSearchParams(link.hash.slice(1)).get('token');
  assert.ok(token);
  assert.equal(Buffer.from(token, 'base64url').length, 32);
  assert.equal(link.search, '');

  const page = await api.request(link.pathname);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.equal((await api.database.user.findUniqueOrThrow({ where: { email } })).status, 'pending');

  await api.database.registrationChallenge.update({
    where: { id: registration.body.attemptId },
    data: { lastSentAt: BigInt(Date.now() - 61_000) },
  });
  assertChallenge(await api.resend(email), 'magic_link');
  const replacement = readMagicLink(api.mailbox[1]);
  const newToken = new URLSearchParams(replacement.hash.slice(1)).get('token');
  assert.ok(newToken);
  assert.notEqual(newToken, token);
  assert.equal((await api.confirm({ token })).status, 400);

  const outcomes = await Promise.all([api.confirm({ token: newToken }), api.confirm({ token: newToken })]);
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 400]);
  assert.equal((await api.database.user.findUniqueOrThrow({ where: { email } })).status, 'active');
});

test('SMTP failure preserves the pending user and allows recovery through resend', async context => {
  const api = await startApplication(context, { method: 'otp' });
  const email = 'smtp@example.com';
  api.sendMail.mock.mockImplementationOnce(async () => { throw new Error('SMTP unavailable'); });

  const failed = await api.register(email);
  assert.equal(failed.status, 503);
  assert.deepEqual(failed.body, { code: 'email_delivery_failed' });
  assert.equal(api.mailbox.length, 0);
  const pending = await api.database.user.findUniqueOrThrow({ where: { email }, include: { registrationChallenge: true } });
  assert.equal(pending.status, 'pending');
  assert.ok(pending.registrationChallenge);
  assert.equal(pending.registrationChallenge.secretHash.length, 32);

  const duplicate = await api.register(email);
  assert.equal(duplicate.status, 409);
  assert.deepEqual(duplicate.body, { code: 'email_already_registered' });
  const { id: attemptId } = pending.registrationChallenge;
  await api.database.registrationChallenge.update({ where: { id: attemptId }, data: { lastSentAt: BigInt(Date.now() - 61_000) } });
  assertChallenge(await api.resend(email), 'otp');
  assert.equal((await api.confirm({ attemptId, code: readOtp(api.mailbox[0]) })).status, 200);
});
