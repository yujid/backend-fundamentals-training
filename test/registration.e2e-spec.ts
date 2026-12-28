import { expect } from '@jest/globals';
import argon2 from 'argon2';
import type { ConfirmationMethod } from '@/core/config/config.types';
import type { ActiveUserDto } from '@/modules/auth/registration/dto/registration.dto';
import type { ChallengeDto } from '@/modules/auth/shared/dto/confirmation.dto';
import {
  createTestApp,
  otp,
  secondsAgo,
  wrongCode,
  type Message,
} from './create-test-app';

const email = 'user@example.test';
const password = '  пароль12  ';

async function start(method?: ConfirmationMethod, limit = 10) {
  const api = await createTestApp(
    {
      REGISTRATION_EMAIL_CONFIRMATION_ENABLED: !!method,
      REGISTRATION_EMAIL_CONFIRMATION_METHOD: method ?? 'otp',
      REGISTRATION_RATE_LIMIT: limit,
    },
    [],
    false,
  );
  const register = (address = email, value: unknown = password) =>
    api.request('/auth/register', {
      payload: { email: address, password: value },
    });
  const confirm = (payload: unknown) =>
    api.request('/auth/register/confirm', { payload });
  const resend = (address = email) =>
    api.request('/auth/register/resend', { payload: { email: address } });
  async function begin() {
    const result = await register();
    expect(result.status).toBe(202);
    expect(result.cookies).toEqual([]);
    expect(result.json()).toEqual({
      method,
      attemptId: expect.any(String),
      confirmationRequired: true,
      expiresInSeconds: 600,
      resendAfterSeconds: 60,
    });
    return result.json<ChallengeDto>().attemptId;
  }
  return { ...api, register, confirm, resend, begin };
}

it('normalizes email and stores independently salted Argon2id hashes of the exact password', async () => {
  const api = await start();
  const created = await api.register('  USER+tag@Example.TEST  ');
  expect(created.status).toBe(201);
  expect(created.cookies).toEqual([]);
  const user = created.json<ActiveUserDto>();
  expect(user).toEqual({
    id: expect.any(String),
    email: 'user+tag@example.test',
    status: 'active',
  });
  const another = await api.register();
  expect(another.status).toBe(201);
  expect((await api.resend(user.email)).json()).toEqual({
    code: 'invalid_confirmation',
  });
  expect(api.mailbox).toHaveLength(0);
  const hash = async (id: string) =>
    (
      await api.users.findOneOrFail({
        where: { id },
        select: { passwordHash: true },
      })
    ).passwordHash;
  const firstHash = await hash(user.id);
  expect(firstHash).toMatch(/^\$argon2id\$/);
  expect(firstHash).not.toEqual(await hash(another.json<ActiveUserDto>().id));
  expect(await argon2.verify(firstHash, password)).toBe(true);
  expect(await argon2.verify(firstHash, password.trim())).toBe(false);
});

it('creates exactly one user for concurrent duplicate emails', async () => {
  const api = await start();
  const results = await Promise.all([
    api.register(' USER@Example.Test '),
    api.register(),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)?.json()).toEqual({
    code: 'email_already_registered',
  });
  expect(await api.users.count()).toBe(1);
});

it('rejects invalid input and counts it towards the registration limit', async () => {
  const api = await start(undefined, 6);
  for (const [address, value] of [
    ['invalid', password],
    [email, 'short1'],
    [email, 'a1'.repeat(65)],
    [email, 12345678],
    [email, 'abcdefgh'],
    [email, '12345678'],
  ] as const) {
    const result = await api.register(address, value);
    expect(result.status).toBe(400);
    expect(result.json()).toEqual({ code: 'invalid_request' });
  }
  const limited = await api.register();
  expect(limited.status).toBe(429);
  expect(limited.json()).toMatchObject({ code: 'rate_limit_exceeded' });
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  expect(await api.users.count()).toBe(0);
});

it('accepts a correct fifth OTP and rejects reuse', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  const code = otp(api.mailbox[0]);
  expect((await api.confirm({ attemptId, code: Number(code) })).json()).toEqual(
    { code: 'invalid_confirmation' },
  );
  for (let i = 0; i < 4; i++)
    expect(
      (await api.confirm({ attemptId, code: wrongCode(code) })).status,
    ).toBe(400);
  const result = await api.confirm({ attemptId, code });
  expect(result.status).toBe(200);
  expect(result.json()).toEqual({
    id: expect.any(String),
    email,
    status: 'active',
  });
  expect(result.cookies).toEqual([]);
  expect((await api.confirm({ attemptId, code })).status).toBe(400);
});

it('commits five wrong codes and leaves the user pending', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  const code = otp(api.mailbox[0]);
  for (let i = 0; i < 5; i++)
    expect(
      (await api.confirm({ attemptId, code: wrongCode(code) })).status,
    ).toBe(400);
  const exhausted = await api.confirm({ attemptId, code });
  expect(exhausted.status).toBe(429);
  expect(exhausted.json()).toEqual({ code: 'otp_attempts_exhausted' });
  expect(
    await api.registrations.findOneByOrFail({ id: attemptId }),
  ).toMatchObject({ attempts: 5, consumedAt: expect.any(Date) });
  expect(await api.users.findOneByOrFail({ email })).toMatchObject({
    status: 'pending',
  });
});

it('enforces cooldown and rotates an expired code on resend', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  const code = otp(api.mailbox[0]);
  const early = await api.resend();
  expect(early.status).toBe(429);
  expect(Number(early.headers['retry-after'])).toBeGreaterThan(0);
  expect(api.mailbox).toHaveLength(1);
  await api.registrations.update(attemptId, {
    lastSentAt: secondsAgo(601),
    attempts: 2,
  });
  expect((await api.confirm({ attemptId, code })).status).toBe(400);
  expect(
    (await api.registrations.findOneByOrFail({ id: attemptId })).attempts,
  ).toBe(2);
  const resent = await api.resend('  USER@Example.Test  ');
  expect(resent.status).toBe(202);
  expect(resent.json()).toMatchObject({
    attemptId,
    method: 'otp',
    confirmationRequired: true,
  });
  const fresh = otp(api.mailbox[1]);
  expect(fresh).not.toBe(code);
  expect(
    (await api.registrations.findOneByOrFail({ id: attemptId })).attempts,
  ).toBe(0);
  expect((await api.confirm({ attemptId, code })).status).toBe(400);
  expect((await api.confirm({ attemptId, code: fresh })).status).toBe(200);
});

function magicLink(message: Message) {
  const link = new URL(message.text.split('\n')[1]);
  expect(link.origin).toBe('https://api.example.test');
  expect(link.search).toBe('');
  const token = new URLSearchParams(link.hash.slice(1)).get('token');
  expect(Buffer.from(token ?? '', 'base64url')).toHaveLength(32);
  return { link, token };
}

it('GET preserves pending status and only one POST of the latest link can activate the user', async () => {
  const api = await start('magic_link');
  const attemptId = await api.begin();
  const { link, token } = magicLink(api.mailbox[0]);
  const page = await api.request(link.pathname, { method: 'GET' });
  expect(page.status).toBe(200);
  expect(page.headers['content-type']).toMatch(/text\/html/);
  expect(page.headers['content-security-policy']).toContain('sha256-');
  expect((await api.users.findOneByOrFail({ email })).status).toBe('pending');
  await api.registrations.update(attemptId, { lastSentAt: secondsAgo(61) });
  expect((await api.resend()).status).toBe(202);
  const replacement = magicLink(api.mailbox[1]);
  expect(replacement.token).not.toBe(token);
  expect((await api.confirm({ token })).status).toBe(400);
  const submit = () => api.confirm({ token: replacement.token });
  const results = await Promise.all([submit(), submit()]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  expect((await api.users.findOneByOrFail({ email })).status).toBe('active');
});

it('keeps pending registration recoverable when SMTP fails', async () => {
  const api = await start('otp');
  api.sendMail.mockRejectedValueOnce(new Error('SMTP failed'));
  const failed = await api.register();
  expect(failed.status).toBe(503);
  expect(failed.json()).toEqual({ code: 'email_delivery_failed' });
  expect(api.mailbox).toHaveLength(0);
  const pending = await api.users.findOneByOrFail({ email });
  expect(pending.status).toBe('pending');
  const challenge = await api.registrations.findOneByOrFail({
    userId: pending.id,
  });
  expect(challenge.secretHash).toHaveLength(32);
  expect((await api.register()).status).toBe(409);
  await api.registrations.update(challenge.id, { lastSentAt: secondsAgo(61) });
  expect((await api.resend()).status).toBe(202);
  expect(
    (await api.confirm({ attemptId: challenge.id, code: otp(api.mailbox[0]) }))
      .status,
  ).toBe(200);
});

it('rolls back the new account if the challenge cannot be saved', async () => {
  const api = await start('otp');
  await api.db.query(
    'ALTER TABLE registration_challenges RENAME TO unavailable_challenges',
  );
  const response = await api.register();
  expect(response.status).toBe(503);
  expect(await api.users.count()).toBe(0);
  expect(api.mailbox).toHaveLength(0);
});

it('sends one replacement email for two simultaneous resend requests', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  await api.registrations.update(attemptId, { lastSentAt: secondsAgo(61) });
  const results = await Promise.all([api.resend(), api.resend()]);
  expect(results.map((r) => r.status).sort()).toEqual([202, 429]);
  expect(api.mailbox).toHaveLength(2);
  expect(
    (await api.confirm({ attemptId, code: otp(api.mailbox[1]) })).status,
  ).toBe(200);
});
