import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Controller, ForbiddenException, Get, Req, UseGuards } from '@nestjs/common';
import argon2 from 'argon2';
import { decodeJwt, SignJWT } from 'jose';
import { AccessGuard } from '../dist/auth/access.guard.js';
import { AuthModule } from '../dist/auth/auth.module.js';
import { SessionTokenService } from '../dist/auth/session-token.service.js';
import { ApiError } from '../dist/common/api-error.js';
import { createTestApp } from '../testing/create-test-app.js';

class ProtectedController {
  get(request) {
    return { userId: request.userId };
  }
}
Controller()(ProtectedController);
UseGuards(AccessGuard)(ProtectedController);
Req()(ProtectedController.prototype, 'get', 0);
Get('protected')(ProtectedController.prototype, 'get', Object.getOwnPropertyDescriptor(ProtectedController.prototype, 'get'));

const password = '  пароль12  ';
const email = 'user@example.test';
const passwordHash = await argon2.hash(password);

async function start(context, { method, corsOrigin } = {}) {
  const api = await createTestApp(context, {
    imports: [AuthModule],
    controllers: [ProtectedController],
    env: {
      TRUST_PROXY: 'loopback',
      CORS_ORIGIN: corsOrigin,
      LOGIN_EMAIL_CONFIRMATION_ENABLED: method ? 'true' : 'false',
      LOGIN_EMAIL_CONFIRMATION_METHOD: method,
    },
  });
  const { db, request, app } = api;
  const user = await db.user.create({ data: { id: randomUUID(), email, passwordHash, status: 'active' } });
  return {
    ...api, user, tokens: app.get(SessionTokenService),
    login: (payload = { email, password }, headers) => request('/auth/login', { payload, headers }),
    confirm: payload => request('/auth/login/confirm', { payload }),
    resend: attemptId => request('/auth/login/resend', { payload: { attemptId } }),
  };
}

const cookie = (response, name) => response.cookies.find(value => value.startsWith(`${name}=`)).split(';')[0];
const otp = message => message.text.match(/\b[0-9]{6}\b/)[0];
const wrongCode = code => code === '000000' ? '000001' : '000000';
const invalidSession = { code: 'invalid_session' };
const invalidCredentials = { code: 'invalid_credentials' };
const invalidConfirmation = { code: 'invalid_confirmation' };

function assertCookies(response, sameSite = 'Strict') {
  assert.equal(response.status, 204);
  assert.equal(response.body, '');
  assert.equal(response.cookies.length, 2);
  for (const value of response.cookies) {
    assert.match(value, /; HttpOnly/);
    assert.match(value, /; Secure/);
    assert.ok(value.includes(`; SameSite=${sameSite}`));
    assert.doesNotMatch(value, /Domain=/i);
  }
  assert.match(response.cookies[0], /Max-Age=900.*Path=\/(?:;|$)/);
  assert.match(response.cookies[1], /Max-Age=2592000.*Path=\/auth\/refresh(?:;|$)/);
}

test('direct login, access guard, stateless refresh and idempotent logout', async context => {
  const api = await start(context);
  const login = await api.login({ email: '  USER@Example.Test ', password });
  assertCookies(login);
  assert.equal(api.mailbox.length, 0);
  const access = cookie(login, 'access_token');
  const refresh = cookie(login, 'refresh_token');
  for (const [value, use, duration] of [[access, 'access', 900], [refresh, 'refresh', 2592000]]) {
    const payload = decodeJwt(value.split('=')[1]);
    assert.deepEqual(payload, { token_use: use, sub: api.user.id, iss: 'test-issuer', aud: 'test-audience', iat: payload.iat, exp: payload.iat + duration });
  }
  const protectedResponse = await api.request('/protected', { method: 'GET', headers: { Cookie: access } });
  assert.equal(protectedResponse.status, 200);
  assert.deepEqual(protectedResponse.body, { userId: api.user.id });
  const refreshHeaders = { Cookie: refresh };
  assertCookies(await api.request('/auth/refresh', { headers: refreshHeaders }));
  assertCookies(await api.request('/auth/refresh', { headers: refreshHeaders }));
  const missing = await api.request('/auth/refresh', { payload: { refreshToken: refresh.split('=')[1] } });
  assert.equal(missing.status, 401);
  assert.deepEqual(missing.body, invalidSession);
  assert.deepEqual((await api.request('/auth/refresh', { headers: { Cookie: access } })).body, invalidSession);
  for (const headers of [{ Cookie: 'access_token=invalid' }, {}]) {
    const logout = await api.request('/auth/logout', { headers });
    assert.equal(logout.status, 204);
    assert.equal(logout.cookies.length, 2);
    assert.match(logout.cookies[0], /^access_token=; Max-Age=0; Path=\/;/);
    assert.match(logout.cookies[1], /^refresh_token=; Max-Age=0; Path=\/auth\/refresh;/);
    assert.ok(logout.cookies.every(value => value.includes('SameSite=Strict') && value.includes('Secure')));
  }
});

test('inactive and missing users cannot log in, use access or refresh', async context => {
  const api = await start(context);
  const login = await api.login();
  const access = cookie(login, 'access_token');
  const refresh = cookie(login, 'refresh_token');
  for (const status of ['pending', 'blocked', 'deleting', 'deleted', 'missing']) {
    if (status === 'missing') await api.db.user.delete({ where: { id: api.user.id } });
    else await api.db.user.update({ where: { id: api.user.id }, data: { status } });
    const headers = { 'X-Forwarded-For': `127.0.0.${['pending', 'blocked', 'deleting', 'deleted', 'missing'].indexOf(status) + 2}` };
    const result = await api.login(undefined, headers);
    assert.equal(result.status, 401);
    assert.deepEqual(result.body, invalidCredentials);
    for (const [path, method, value] of [['/protected', 'GET', access], ['/auth/refresh', 'POST', refresh]]) {
      const request = await api.request(path, { method, headers: { Cookie: value } });
      assert.equal(request.status, 401);
      assert.deepEqual(request.body, invalidSession);
      assert.deepEqual(request.cookies, []);
    }
  }
});

test('verification rejects malformed, expired or wrongly signed tokens and invalid claims', async context => {
  const api = await start(context);
  const { accessSecret, refreshSecret, issuer, audience } = api.config.authentication;
  const now = Math.floor(Date.now() / 1000);
  const sign = ({ key = accessSecret, exp = now + 60, iat = now, aud = audience, use = 'access' } = {}) =>
    new SignJWT({ token_use: use }).setProtectedHeader({ alg: 'HS256' }).setSubject(api.user.id)
      .setIssuer(issuer).setAudience(aud).setIssuedAt(iat).setExpirationTime(exp).sign(key);
  const bad = ['bad.jwt', await sign({ key: refreshSecret }), await sign({ use: 'refresh' }), await sign({ aud: 'foreign' }),
    await sign({ iat: now - 60, exp: now - 31 }), await sign({ iat: now + 31 })];
  for (const token of bad) {
    const response = await api.request('/protected', { method: 'GET', headers: { Cookie: `access_token=${token}` } });
    assert.equal(response.status, 401);
    assert.deepEqual(response.body, invalidSession);
  }
  const tolerated = await sign({ iat: now - 60, exp: now - 10 });
  assert.equal((await api.request('/protected', { method: 'GET', headers: { Cookie: `access_token=${tolerated}` } })).status, 200);
});

test('login limits failures per normalized email and IP, and login and refresh have separate IP limits', async context => {
  const api = await start(context);
  const attempts = await Promise.all(Array.from({ length: 6 }, () => api.login({ email: '  USER@example.test ', password: 'bad-password' })));
  assert.deepEqual(attempts.map(result => result.status).sort(), [401, 401, 401, 401, 401, 429]);
  assert.deepEqual(attempts.find(result => result.status === 401).body, invalidCredentials);
  assertCookies(await api.login(undefined, { 'X-Forwarded-For': '127.0.0.2' }));
  const login = await Promise.all(Array.from({ length: 25 }, () => api.login({ email: 'bad-format', password })));
  assert.equal(login.filter(result => result.status === 400).length, 24);
  assert.equal(login.filter(result => result.status === 429).length, 1);
  const refresh = await Promise.all(Array.from({ length: 31 }, () => api.request('/auth/refresh')));
  assert.equal(refresh.filter(result => result.status === 401).length, 30);
  assert.equal(refresh.filter(result => result.status === 429).length, 1);
});

test('OTP accepts the correct fifth attempt and only one concurrent confirmation succeeds', async context => {
  const api = await start(context, { method: 'otp' });
  const login = await api.login();
  assert.equal(login.status, 202);
  const { attemptId } = login.body;
  assert.deepEqual(login.body, { method: 'otp', confirmationRequired: true, attemptId, expiresInSeconds: 600, resendAfterSeconds: 60 });
  assert.deepEqual(login.cookies, []);
  const code = otp(api.mailbox[0]);
  for (const _ of [1, 2, 3, 4]) assert.deepEqual((await api.confirm({ attemptId, code: wrongCode(code) })).body, invalidConfirmation);
  const results = await Promise.all([api.confirm({ attemptId, code }), api.confirm({ attemptId, code })]);
  assert.deepEqual(results.map(result => result.status).sort(), [204, 400]);
  assertCookies(results.find(result => result.status === 204));
});

test('the fifth wrong code consumes the attempt and further confirm and resend return 429', async context => {
  const api = await start(context, { method: 'otp' });
  const login = await api.login();
  const { attemptId } = login.body;
  const code = otp(api.mailbox[0]);
  for (const _ of [1, 2, 3, 4, 5]) assert.equal((await api.confirm({ attemptId, code: wrongCode(code) })).status, 400);
  const exhausted = await api.confirm({ attemptId, code });
  assert.equal(exhausted.status, 429);
  assert.deepEqual(exhausted.body, { code: 'otp_attempts_exhausted' });
  assert.equal((await api.resend(attemptId)).status, 429);
});

test('resend rotates an expired code and next login replaces the unfinished attempt after cooldown', async context => {
  const api = await start(context, { method: 'otp' });
  const { attemptId } = (await api.login()).body;
  const code = otp(api.mailbox[0]);
  for (const early of [await api.login(), await api.resend(attemptId)]) {
    assert.equal(early.status, 429);
    assert.ok(early.body.retryAfterSeconds > 0);
  }
  const age = seconds => api.db.loginChallenge.update({ where: { id: attemptId }, data: { lastSentAt: BigInt(Date.now() - seconds * 1000) } });
  await age(601);
  assert.equal((await api.confirm({ attemptId, code })).status, 400);
  assert.equal((await api.db.loginChallenge.findUniqueOrThrow({ where: { id: attemptId } })).attempts, 0);
  const resent = await api.resend(attemptId);
  assert.equal(resent.status, 202);
  assert.deepEqual(resent.body, { attemptId, method: 'otp', expiresInSeconds: 600, resendAfterSeconds: 60 });
  const freshCode = otp(api.mailbox[1]);
  assert.notEqual(freshCode, code);
  assert.equal((await api.confirm({ attemptId, code })).status, 400);
  await age(61);
  const replacement = await api.login();
  assert.equal(replacement.status, 202);
  assert.notEqual(replacement.body.attemptId, attemptId);
  assert.equal((await api.confirm({ attemptId, code: freshCode })).status, 400);
  const replacementCode = otp(api.mailbox[2]);
  assert.notEqual(replacementCode, freshCode);
  assertCookies(await api.confirm({ attemptId: replacement.body.attemptId, code: replacementCode }));
});

test('magic link carries a fragment, requires POST and is single-use', async context => {
  const api = await start(context, { method: 'magic_link' });
  const login = await api.login();
  const { attemptId } = login.body;
  const link = new URL(api.mailbox[0].text.split('\n')[1]);
  const token = new URLSearchParams(link.hash.slice(1)).get('token');
  assert.equal(link.search, '');
  assert.equal(token.split('.')[0], attemptId);
  assert.equal(Buffer.from(token.split('.')[1], 'base64url').length, 32);
  assert.equal((await api.request(link.pathname, { method: 'GET' })).status, 200);
  const wrong = randomBytes(32).toString('base64url');
  assert.equal((await api.confirm({ token: `${attemptId}.${wrong}` })).status, 400);
  assert.equal((await api.db.loginChallenge.findUniqueOrThrow({ where: { id: attemptId } })).attempts, 0);
  assertCookies(await api.confirm({ token }));
  assert.equal((await api.confirm({ token })).status, 400);
});

test('SMTP failure leaves a usable attempt and token signing failure rolls back confirmation', async context => {
  const api = await start(context, { method: 'otp' });
  api.sendMail.mock.mockImplementationOnce(async () => { throw new Error('SMTP failed'); });
  const login = await api.login();
  assert.equal(login.status, 503);
  const { attemptId } = login.body;
  assert.deepEqual(login.body, { code: 'email_delivery_failed', confirmationRequired: true, method: 'otp', attemptId, retryAfterSeconds: 60 });
  assert.deepEqual(login.cookies, []);
  await api.db.loginChallenge.update({ where: { id: attemptId }, data: { lastSentAt: BigInt(Date.now() - 61_000) } });
  assert.equal((await api.resend(attemptId)).status, 202);
  const signing = context.mock.method(api.tokens, 'issue');
  signing.mock.mockImplementationOnce(async () => { throw new ApiError(503, 'service_unavailable'); });
  const body = { attemptId, code: otp(api.mailbox[0]) };
  const failed = await api.confirm(body);
  assert.equal(failed.status, 503);
  assert.deepEqual(failed.cookies, []);
  assert.equal((await api.db.loginChallenge.findUniqueOrThrow({ where: { id: attemptId } })).consumedReason, null);
  assertCookies(await api.confirm(body));
});

test('refresh returns 503 without cookies when signing or the database is unavailable', async context => {
  const api = await start(context);
  const login = await api.login();
  const headers = { Cookie: cookie(login, 'refresh_token') };
  const signing = context.mock.method(api.tokens, 'issue');
  signing.mock.mockImplementationOnce(async () => { throw new ApiError(503, 'service_unavailable'); });
  const failed = await api.request('/auth/refresh', { headers });
  assert.equal(failed.status, 503);
  assert.deepEqual(failed.cookies, []);
  assertCookies(await api.request('/auth/refresh', { headers }));

  const insecure = await api.request('/protected', {
    method: 'GET', headers: { Cookie: cookie(login, 'access_token'), 'X-Forwarded-Proto': 'http' },
  });
  assert.deepEqual(insecure.body, { code: 'https_required' });
  await api.db.$executeRaw`DROP TABLE users`;
  const unavailable = await api.request('/auth/refresh', { headers });
  assert.equal(unavailable.status, 503);
  assert.deepEqual(unavailable.body, { code: 'service_unavailable' });
  assert.deepEqual(unavailable.cookies, []);
});

test('invalid confirmation payloads are rejected before finding an attempt', async context => {
  const api = await start(context, { method: 'otp' });
  for (const payload of [{ token: 'bad-token' }, { attemptId: randomUUID(), code: '123456\n' }]) {
    const response = await api.confirm(payload);
    assert.equal(response.status, 400);
    assert.deepEqual(response.body, invalidConfirmation);
  }
});

test('a failed resend commits the replacement and keeps the 60-second cooldown', async context => {
  const api = await start(context, { method: 'otp' });
  const { attemptId } = (await api.login()).body;
  const previous = await api.db.loginChallenge.findUniqueOrThrow({ where: { id: attemptId } });
  await api.db.loginChallenge.update({ where: { id: attemptId }, data: { lastSentAt: BigInt(Date.now() - 61_000) } });
  api.sendMail.mock.mockImplementationOnce(async () => { throw new Error('SMTP failed'); });
  const failed = await api.resend(attemptId);
  assert.equal(failed.status, 503);
  assert.equal(failed.body.code, 'email_delivery_failed');
  const current = await api.db.loginChallenge.findUniqueOrThrow({ where: { id: attemptId } });
  assert.notDeepEqual(previous.secretHash, current.secretHash);
  assert.equal((await api.confirm({ attemptId, code: otp(api.mailbox[0]) })).status, 400);
  assert.equal((await api.resend(attemptId)).status, 429);
});

test('a change to inactive consumes a live attempt and returns neutral credentials error', async context => {
  const api = await start(context, { method: 'otp' });
  const { attemptId } = (await api.login()).body;
  await api.db.user.update({ where: { id: api.user.id }, data: { status: 'blocked' } });
  const body = { attemptId, code: otp(api.mailbox[0]) };
  const first = await api.confirm(body);
  assert.equal(first.status, 401);
  assert.deepEqual(first.body, invalidCredentials);
  assert.equal((await api.confirm(body)).status, 400);
  assert.equal((await api.resend(attemptId)).status, 400);
});

for (const [frontend, sameSite] of [['https://app.example.test', 'Strict'], ['https://other.test', 'None']]) {
  test(`cross-origin CSRF and cookie policy for SameSite=${sameSite}`, async context => {
    const api = await start(context, { corsOrigin: frontend });
    const correct = { Origin: frontend, 'X-CSRF-Protection': '1' };
    for (const headers of [{}, { Origin: frontend }, { ...correct, Origin: 'https://unknown.example.test' }]) {
      const denied = await api.login(undefined, headers);
      assert.equal(denied.status, 403);
      assert.deepEqual(denied.body, { code: 'csrf_rejected' });
    }
    const preflight = await api.request('/auth/login', {
      method: 'OPTIONS',
      headers: { Origin: frontend, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'X-CSRF-Protection' },
    });
    assert.equal(preflight.headers.get('access-control-allow-origin'), frontend);
    assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true');
    assert.match(preflight.headers.get('access-control-allow-headers'), /X-CSRF-Protection/i);
    assertCookies(await api.login(undefined, correct), sameSite);
    const deniedLogout = await api.request('/auth/logout', { headers: { Origin: frontend } });
    assert.deepEqual(deniedLogout.body, { code: 'csrf_rejected' });
    const cleared = await api.request('/auth/logout', { headers: correct });
    assert.equal(cleared.status, 204);
    assert.ok(cleared.cookies.every(value => value.includes(`SameSite=${sameSite}`)));
  });
}

test('requests using HTTP cannot create authentication cookies', async context => {
  const api = await start(context);
  const response = await api.login(undefined, { 'X-Forwarded-Proto': 'http' });
  assert.equal(response.status, 403);
  assert.deepEqual(response.body, { code: 'https_required' });
  assert.deepEqual(response.cookies, []);
});

test('HTTP errors preserve their status and unexpected errors stay internal', async context => {
  const api = await start(context);
  const issue = context.mock.method(api.tokens, 'issue');
  issue.mock.mockImplementationOnce(async () => { throw new ForbiddenException(); });
  const forbidden = await api.login();
  assert.equal(forbidden.status, 403);
  assert.deepEqual(forbidden.body, { code: 'forbidden' });

  issue.mock.mockImplementationOnce(async () => { throw new TypeError('internal detail'); });
  const failed = await api.login();
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, { code: 'internal_server_error' });
  assert.deepEqual(failed.cookies, []);
});

test('CSRF, HTTPS and IP limits run before JSON parsing', async context => {
  const api = await start(context);
  const malformed = { rawBody: '{' };
  const rejected = await api.request('/auth/login', { ...malformed, headers: { Origin: 'https://foreign.test' } });
  assert.equal(rejected.status, 403);
  assert.deepEqual(rejected.body, { code: 'csrf_rejected' });
  const insecure = await api.request('/auth/login', { ...malformed, headers: { 'X-Forwarded-Proto': 'http' } });
  assert.equal(insecure.status, 403);
  assert.deepEqual(insecure.body, { code: 'https_required' });
  for (const path of ['/auth/login/confirm', '/auth/register/confirm']) {
    const result = await api.request(path, malformed);
    assert.equal(result.status, 400);
    assert.deepEqual(result.body, invalidConfirmation);
  }
  for (const result of await Promise.all(Array.from({ length: 30 }, () => api.request('/auth/login', malformed)))) {
    assert.equal(result.status, 400);
    assert.deepEqual(result.body, { code: 'invalid_request' });
  }
  const limited = await api.login();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
});

test('OpenAPI documents the login challenge, cookies and refresh authentication', async context => {
  const api = await start(context);
  const { body } = await api.request('/openapi.json', { method: 'GET' });
  const login = body.paths['/auth/login'].post;
  assert.ok(login.responses[202].content['application/json'].schema.properties.attemptId);
  assert.ok(login.responses[204].headers['Set-Cookie']);
  assert.deepEqual(body.paths['/auth/refresh'].post.security, [{ refresh_token: [] }]);
  assert.equal(body.paths['/auth/login/confirm'].post.requestBody.content['application/json'].schema.oneOf.length, 2);
});

test('unexpected exceptions inside a challenge transaction roll back and return 500', async context => {
  const api = await start(context, { method: 'otp' });
  const { attemptId } = (await api.login()).body;
  const body = { attemptId, code: otp(api.mailbox[0]) };
  context.mock.method(api.tokens, 'issue').mock.mockImplementationOnce(async () => {
    throw new TypeError('unexpected internal error');
  });
  const failed = await api.confirm(body);
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, { code: 'internal_server_error' });
  assert.deepEqual(failed.cookies, []);
  assertCookies(await api.confirm(body));
});

test('registration and login keep independent confirmation settings and body limits', async context => {
  const api = await start(context, { method: 'otp' });
  const payload = { email: 'new@example.test', password };
  const registration = await api.request('/auth/register', { payload });
  assert.equal(registration.status, 201);
  assert.equal(registration.body.status, 'active');
  assert.equal(api.mailbox.length, 0);
  assert.equal((await api.login(payload)).status, 202);
  assert.equal(api.mailbox.length, 1);

  for (const path of ['/auth/login', '/auth/register']) {
    const result = await api.request(path, { payload: { ...payload, password: 'a'.repeat(8192) } });
    assert.equal(result.status, 400);
    assert.deepEqual(result.body, { code: 'invalid_request' });
  }
});

test('unavailable challenge storage returns 503 before sending mail or setting cookies', async context => {
  const api = await start(context, { method: 'otp' });
  await api.db.$executeRaw`DROP TABLE login_challenges`;
  const result = await api.login();
  assert.equal(result.status, 503);
  assert.deepEqual(result.body, { code: 'service_unavailable' });
  assert.deepEqual(result.cookies, []);
  assert.equal(api.mailbox.length, 0);
  assert.equal((await api.request('/health', { method: 'GET' })).status, 503);
});
