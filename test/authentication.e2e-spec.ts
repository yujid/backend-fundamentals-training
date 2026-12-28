import { randomUUID, randomBytes } from 'node:crypto';
import { expect } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import argon2 from 'argon2';
import { decodeJwt, SignJWT } from 'jose';
import type { ConfirmationMethod } from '@/core/config/config.types';
import { ApiError } from '@/core/http/api-error';
import { SessionTokenService } from '@/modules/auth/authentication/services/session-token.service';
import type { ChallengeDto } from '@/modules/auth/shared/dto/confirmation.dto';
import {
  createTestApp,
  otp,
  secondsAgo,
  wrongCode,
  type ApiResponse,
} from './create-test-app';
import { assignRole } from './rbac-fixture';

const email = 'user@example.test';
const password = '  пароль12  ';
const credentials = { email, password };
let passwordHash: string;
beforeAll(async () => {
  passwordHash = await argon2.hash(password);
});

async function start(method?: ConfirmationMethod, origin?: string) {
  const api = await createTestApp({
    LOGIN_EMAIL_CONFIRMATION_ENABLED: !!method,
    LOGIN_EMAIL_CONFIRMATION_METHOD: method ?? 'otp',
    CORS_ORIGIN: origin,
  });
  const id = randomUUID();
  await api.users.insert({ id, email, passwordHash, status: 'active' });
  await assignRole(api.db, id, 'user');
  const login = (payload = credentials, headers?: Record<string, string>) =>
    api.request('/auth/login', { payload, headers });
  const confirm = (payload: unknown) =>
    api.request('/auth/login/confirm', { payload });
  const resend = (attemptId: string) =>
    api.request('/auth/login/resend', { payload: { attemptId } });
  const refresh = (cookie: string) =>
    api.request('/auth/refresh', { headers: { cookie } });
  const access = (cookie: string) =>
    api.request('/protected', { method: 'GET', headers: { cookie } });
  async function begin() {
    const result = await login();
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
  return {
    ...api,
    id,
    login,
    confirm,
    resend,
    refresh,
    access,
    begin,
    tokens: api.app.get(SessionTokenService),
  };
}

function expectSession(result: ApiResponse, sameSite = 'Strict') {
  expect(result.status).toBe(204);
  expect(result.text).toBe('');
  expect(result.cookies).toHaveLength(2);
  for (const cookie of result.cookies) {
    expect(cookie).toContain('; HttpOnly');
    expect(cookie).toContain('; Secure');
    expect(cookie).toContain('SameSite=' + sameSite);
    expect(cookie).not.toContain('Domain=');
  }
  expect(result.cookies[0]).toMatch(/^access_token=.*Max-Age=900.*Path=\/;/);
  expect(result.cookies[1]).toMatch(
    /^refresh_token=.*Max-Age=2592000.*Path=\/auth\/refresh;/,
  );
  return result.cookies.map((cookie) => cookie.split(';')[0]);
}

it('sets scoped cookies, checks access, refreshes statelessly and clears cookies on every logout', async () => {
  const api = await start();
  const [access, refresh] = expectSession(
    await api.login({ email: ' USER@Example.Test ', password }),
  );
  expect(api.mailbox).toHaveLength(0);
  for (const [cookie, use, ttl] of [
    [access, 'access', 900],
    [refresh, 'refresh', 2592000],
  ] as const) {
    const claims = decodeJwt(cookie.split('=')[1]);
    expect(claims).toEqual({
      token_use: use,
      sub: api.id,
      iss: 'test-issuer',
      aud: 'test-audience',
      iat: expect.any(Number),
      exp: Number(claims.iat) + ttl,
    });
  }
  expect((await api.access(access)).json()).toEqual({ userId: api.id });
  expectSession(await api.refresh(refresh));
  expectSession(await api.refresh(refresh));
  const bodyOnly = await api.request('/auth/refresh', {
    payload: { refreshToken: refresh.split('=')[1] },
  });
  expect(bodyOnly.status).toBe(401);
  expect(bodyOnly.json()).toEqual({ code: 'invalid_session' });
  expect((await api.refresh(access)).status).toBe(401);
  for (const cookie of ['access_token=invalid', '']) {
    const logout = await api.request('/auth/logout', { headers: { cookie } });
    expect(logout.status).toBe(204);
    expect(logout.cookies[0]).toMatch(/^access_token=; Max-Age=0; Path=\/;/);
    expect(logout.cookies[1]).toMatch(
      /^refresh_token=; Max-Age=0; Path=\/auth\/refresh;/,
    );
    for (const value of logout.cookies)
      expect(value).toContain('SameSite=Strict');
  }
});

it('rejects login, access and refresh for all inactive and missing users', async () => {
  const api = await start();
  const [access, refresh] = expectSession(await api.login());
  for (const status of [
    'pending',
    'blocked',
    'deleting',
    'deleted',
    'missing',
  ] as const) {
    if (status === 'missing') await api.users.delete(api.id);
    else await api.users.update(api.id, { status });
    const result = await api.login();
    expect(result.status).toBe(401);
    expect(result.json()).toEqual({ code: 'invalid_credentials' });
    for (const response of [
      await api.access(access),
      await api.refresh(refresh),
    ]) {
      expect(response.status).toBe(401);
      expect(response.json()).toEqual({ code: 'invalid_session' });
      expect(response.cookies).toEqual([]);
    }
  }
});

it('validates JWT type, key, audience and timestamps with 30 seconds of tolerance', async () => {
  const api = await start();
  const now = Math.floor(Date.now() / 1000);
  const sign = ({
    key = api.config.get('JWT_ACCESS_SECRET'),
    exp = now + 120,
    iat = now,
    aud = 'test-audience',
    issuer = 'test-issuer',
    sub = api.id as string,
    use = 'access',
  } = {}) =>
    new SignJWT({ token_use: use })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(sub)
      .setIssuer(issuer)
      .setAudience(aud)
      .setIssuedAt(iat)
      .setExpirationTime(exp)
      .sign(Buffer.from(key));
  const bad = [
    'bad.jwt',
    await sign({ key: api.config.get('JWT_REFRESH_SECRET') }),
    await sign({ use: 'refresh' }),
    await sign({ aud: 'foreign' }),
    await sign({ issuer: 'foreign' }),
    await sign({ sub: '' }),
    await sign({ iat: now - 90, exp: now - 31 }),
    await sign({ iat: now + 60 }),
  ];
  for (const token of bad) {
    const result = await api.access('access_token=' + token);
    expect(result.status).toBe(401);
    expect(result.json()).toEqual({ code: 'invalid_session' });
  }
  expect(
    (
      await api.access(
        'access_token=' + (await sign({ iat: now - 60, exp: now - 10 })),
      )
    ).status,
  ).toBe(200);
});

it('limits concurrent failures per email and IP, with independent IP limits for login and refresh', async () => {
  const api = await start();
  const attempts = await Promise.all(
    Array.from({ length: 6 }, (_, i) =>
      api.login({
        email: i % 2 ? email : ' USER@example.test ',
        password: 'bad-password',
      }),
    ),
  );
  expect(attempts.map((r) => r.status).sort()).toEqual([
    401, 401, 401, 401, 401, 429,
  ]);
  expectSession(await api.login(undefined, { 'x-forwarded-for': '127.0.0.2' }));
  const logins = await Promise.all(
    Array.from({ length: 25 }, () => api.login({ email: 'bad', password })),
  );
  expect(logins.filter((r) => r.status === 400)).toHaveLength(24);
  expect(logins.filter((r) => r.status === 429)).toHaveLength(1);
  const refresh = await Promise.all(
    Array.from({ length: 31 }, () => api.request('/auth/refresh')),
  );
  expect(refresh.filter((r) => r.status === 401)).toHaveLength(30);
  expect(refresh.filter((r) => r.status === 429)).toHaveLength(1);
});

it('accepts a correct fifth OTP only once under concurrent confirmation', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  const code = otp(api.mailbox[0]);
  for (let i = 0; i < 4; i++)
    expect(
      (await api.confirm({ attemptId, code: wrongCode(code) })).json(),
    ).toEqual({ code: 'invalid_confirmation' });
  const results = await Promise.all([
    api.confirm({ attemptId, code }),
    api.confirm({ attemptId, code }),
  ]);
  results.sort((a, b) => a.status - b.status);
  expectSession(results[0]);
  expect(results[1].status).toBe(400);
});

it('blocks confirmation and resend after five wrong OTPs', async () => {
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
  expect((await api.resend(attemptId)).status).toBe(429);
});

it('rotates expired OTPs and replaces unfinished attempts after cooldown', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  const code = otp(api.mailbox[0]);
  for (const early of [await api.login(), await api.resend(attemptId)]) {
    expect(early.status).toBe(429);
    expect(Number(early.headers['retry-after'])).toBeGreaterThan(0);
  }
  await api.logins.update(attemptId, { lastSentAt: secondsAgo(601) });
  expect((await api.confirm({ attemptId, code })).status).toBe(400);
  expect((await api.logins.findOneByOrFail({ id: attemptId })).attempts).toBe(
    0,
  );
  const resent = await api.resend(attemptId);
  expect(resent.status).toBe(202);
  expect(resent.json()).toEqual({
    attemptId,
    method: 'otp',
    expiresInSeconds: 600,
    resendAfterSeconds: 60,
  });
  const freshCode = otp(api.mailbox[1]);
  expect(freshCode).not.toBe(code);
  expect((await api.confirm({ attemptId, code })).status).toBe(400);
  await api.logins.update(attemptId, { lastSentAt: secondsAgo(61) });
  const replacement = await api.begin();
  expect(replacement).not.toBe(attemptId);
  expect((await api.confirm({ attemptId, code: freshCode })).status).toBe(400);
  expectSession(
    await api.confirm({ attemptId: replacement, code: otp(api.mailbox[2]) }),
  );
});

it('delivers the link token in a fragment, requires POST and prevents reuse', async () => {
  const api = await start('magic_link');
  const attemptId = await api.begin();
  const link = new URL(api.mailbox[0].text.split('\n')[1]);
  const token = new URLSearchParams(link.hash.slice(1)).get('token') ?? '';
  expect(link.search).toBe('');
  expect(token.split('.')[0]).toBe(attemptId);
  expect(Buffer.from(token.split('.')[1], 'base64url')).toHaveLength(32);
  expect((await api.request(link.pathname, { method: 'GET' })).status).toBe(
    200,
  );
  expect(
    (
      await api.confirm({
        token: attemptId + '.' + randomBytes(32).toString('base64url'),
      })
    ).status,
  ).toBe(400);
  expect((await api.logins.findOneByOrFail({ id: attemptId })).attempts).toBe(
    0,
  );
  expectSession(await api.confirm({ token }));
  expect((await api.confirm({ token })).status).toBe(400);
});

it('preserves the attempt on SMTP failure and rolls back failed confirmation', async () => {
  const api = await start('otp');
  api.sendMail.mockRejectedValueOnce(new Error('SMTP failed'));
  const login = await api.login();
  expect(login.status).toBe(503);
  const { attemptId } = login.json<ChallengeDto>();
  expect(login.json()).toEqual({
    attemptId,
    method: 'otp',
    confirmationRequired: true,
    code: 'email_delivery_failed',
    retryAfterSeconds: 60,
  });
  expect(login.cookies).toEqual([]);
  await api.logins.update(attemptId, { lastSentAt: secondsAgo(61) });
  expect((await api.resend(attemptId)).status).toBe(202);
  const body = { attemptId, code: otp(api.mailbox[0]) };
  const issue = jest.spyOn(api.tokens, 'issue');
  for (const [error, status] of [
    [new ApiError(503, 'service_unavailable'), 503],
    [new TypeError('internal detail'), 500],
  ] as const) {
    issue.mockRejectedValueOnce(error);
    const failed = await api.confirm(body);
    expect(failed.status).toBe(status);
    expect(failed.cookies).toEqual([]);
    expect(
      (await api.logins.findOneByOrFail({ id: attemptId })).consumedReason,
    ).toBeNull();
  }
  expectSession(await api.confirm(body));
});

it('does not set cookies on refresh when signing or storage fails', async () => {
  const api = await start();
  const [access, refresh] = expectSession(await api.login());
  jest
    .spyOn(api.tokens, 'issue')
    .mockRejectedValueOnce(new ApiError(503, 'service_unavailable'));
  const failed = await api.refresh(refresh);
  expect(failed.status).toBe(503);
  expect(failed.cookies).toEqual([]);
  expectSession(await api.refresh(refresh));
  const insecure = await api.request('/protected', {
    method: 'GET',
    headers: { cookie: access, 'x-forwarded-proto': 'http' },
  });
  expect(insecure.json()).toEqual({ code: 'https_required' });
  await api.db.query('ALTER TABLE users RENAME TO unavailable_users');
  const unavailable = await api.refresh(refresh);
  expect(unavailable.status).toBe(503);
  expect(unavailable.json()).toEqual({ code: 'service_unavailable' });
  expect(unavailable.cookies).toEqual([]);
});

it('rejects malformed or mixed confirmation bodies before consuming attempts', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  const code = otp(api.mailbox[0]);
  for (const payload of [
    { token: 'bad-token' },
    { attemptId, code: '123456\n' },
    { attemptId, code, token: 'bad' },
    { attemptId, code, extra: true },
  ]) {
    const result = await api.confirm(payload);
    expect(result.status).toBe(400);
    expect(result.json()).toEqual({ code: 'invalid_confirmation' });
  }
  expectSession(await api.confirm({ attemptId, code }));
});

it('commits replacement and cooldown even on a failed resend', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  await api.logins.update(attemptId, { lastSentAt: secondsAgo(61) });
  api.sendMail.mockRejectedValueOnce(new Error('SMTP failed'));
  const failed = await api.resend(attemptId);
  expect(failed.status).toBe(503);
  expect(failed.json()).toMatchObject({ code: 'email_delivery_failed' });
  expect(
    (await api.confirm({ attemptId, code: otp(api.mailbox[0]) })).status,
  ).toBe(400);
  expect((await api.resend(attemptId)).status).toBe(429);
});

it('consumes an attempt when the user becomes inactive', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  await api.users.update(api.id, { status: 'blocked' });
  const body = { attemptId, code: otp(api.mailbox[0]) };
  const first = await api.confirm(body);
  expect(first.status).toBe(401);
  expect(first.json()).toEqual({ code: 'invalid_credentials' });
  expect((await api.confirm(body)).status).toBe(400);
  expect((await api.resend(attemptId)).status).toBe(400);
});

it.each([
  ['https://app.example.test', 'Strict'],
  ['https://other.test', 'None'],
])('enforces CSRF for %s with SameSite=%s', async (origin, sameSite) => {
  const api = await start(undefined, origin);
  const correct = { origin, 'x-csrf-protection': '1' };
  const deniedHeaders: Record<string, string>[] = [
    {},
    { origin },
    { ...correct, origin: 'https://unknown.example.test' },
  ];
  for (const headers of deniedHeaders) {
    const denied = await api.login(undefined, headers);
    expect(denied.status).toBe(403);
    expect(denied.json()).toEqual({ code: 'csrf_rejected' });
  }
  const preflight = await api.request('/auth/login', {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'X-CSRF-Protection',
    },
  });
  expect(preflight.headers['access-control-allow-origin']).toBe(origin);
  expect(preflight.headers['access-control-allow-credentials']).toBe('true');
  expect(preflight.headers['access-control-allow-headers']).toMatch(
    /X-CSRF-Protection/i,
  );
  expectSession(await api.login(undefined, correct), sameSite);
  expect(
    (await api.request('/auth/logout', { headers: { origin } })).json(),
  ).toEqual({ code: 'csrf_rejected' });
  const cleared = await api.request('/auth/logout', { headers: correct });
  expect(cleared.status).toBe(204);
  for (const value of cleared.cookies)
    expect(value).toContain('SameSite=' + sameSite);
});

it('preserves HTTP errors and hides unexpected error details', async () => {
  const api = await start();
  const issue = jest.spyOn(api.tokens, 'issue');
  issue.mockRejectedValueOnce(new ForbiddenException());
  const forbidden = await api.login();
  expect(forbidden.status).toBe(403);
  expect(forbidden.json()).toEqual({ code: 'forbidden' });
  issue.mockRejectedValueOnce(new TypeError('internal detail'));
  const failed = await api.login();
  expect(failed.status).toBe(500);
  expect(failed.json()).toEqual({ code: 'internal_server_error' });
  expect(failed.cookies).toEqual([]);
});

it('checks HTTPS, CSRF and IP limits before parsing JSON', async () => {
  const api = await start();
  const http = { 'x-forwarded-proto': 'http' };
  const direct = await api.login(undefined, http);
  expect(direct.status).toBe(403);
  expect(direct.cookies).toEqual([]);
  const malformed = { rawBody: '{' };
  const rejected = await api.request('/auth/login', {
    ...malformed,
    headers: { origin: 'https://foreign.test' },
  });
  expect(rejected.status).toBe(403);
  expect(rejected.json()).toEqual({ code: 'csrf_rejected' });
  const insecure = await api.request('/auth/login', {
    ...malformed,
    headers: http,
  });
  expect(insecure.status).toBe(403);
  expect(insecure.json()).toEqual({ code: 'https_required' });
  for (const path of ['/auth/login/confirm', '/auth/register/confirm']) {
    const result = await api.request(path, malformed);
    expect(result.status).toBe(400);
    expect(result.json()).toEqual({ code: 'invalid_confirmation' });
  }
  const results = await Promise.all(
    Array.from({ length: 30 }, () => api.request('/auth/login', malformed)),
  );
  for (const r of results) {
    expect(r.status).toBe(400);
    expect(r.json()).toEqual({ code: 'invalid_request' });
  }
  const limited = await api.login();
  expect(limited.status).toBe(429);
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
});

it('keeps confirmation settings independent and both body limits at 8 KiB', async () => {
  const api = await start('otp');
  const payload = { email: 'new@example.test', password };
  const registered = await api.request('/auth/register', { payload });
  expect(registered.status).toBe(201);
  expect(registered.json()).toMatchObject({ status: 'active' });
  expect(api.mailbox).toHaveLength(0);
  expect((await api.login(payload)).status).toBe(202);
  expect(api.mailbox).toHaveLength(1);
  for (const path of ['/auth/login', '/auth/register']) {
    const result = await api.request(path, {
      payload: { ...payload, password: 'a'.repeat(8192) },
    });
    expect(result.status).toBe(400);
    expect(result.json()).toEqual({ code: 'invalid_request' });
  }
});

it('reports unavailable storage before sending email or setting cookies', async () => {
  const api = await start('otp');
  await api.db.query(
    'ALTER TABLE login_challenges RENAME TO unavailable_challenges',
  );
  const failed = await api.login();
  expect(failed.status).toBe(503);
  expect(failed.json()).toEqual({ code: 'service_unavailable' });
  expect(failed.cookies).toEqual([]);
  expect(api.mailbox).toHaveLength(0);
  expect((await api.request('/health', { method: 'GET' })).status).toBe(503);
});

it('serializes competing login and resend requests after cooldown', async () => {
  const api = await start('otp');
  const attemptId = await api.begin();
  await api.logins.update(attemptId, { lastSentAt: secondsAgo(61) });
  const [login, resend] = await Promise.all([
    api.login(),
    api.resend(attemptId),
  ]);
  // Login replaces the old attempt. Resend keeps it and restarts the cooldown.
  expect([
    [202, 400],
    [429, 202],
  ]).toContainEqual([login.status, resend.status]);
  expect(api.mailbox).toHaveLength(2);
  const successful = login.status === 202 ? login : resend;
  expectSession(
    await api.confirm({
      attemptId: successful.json<ChallengeDto>().attemptId,
      code: otp(api.mailbox[1]),
    }),
  );
});
