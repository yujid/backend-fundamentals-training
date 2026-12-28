import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { expect } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { PhotoStorage } from '@/core/storage/photo-storage';
import { SessionTokenService } from '@/modules/auth/authentication/services/session-token.service';
import { RbacService } from '@/modules/rbac/services/rbac.service';
import { userStatuses } from '@/modules/users/entities/user.entity';
import { UsersService } from '@/modules/users/services/users.service';
import { createTestApp } from './create-test-app';
import { assignRole, bootstrapId } from './rbac-fixture';

const memberId = randomUUID();
const key = 'private-photo-key';
const webp = Buffer.from(
  'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
  'base64',
);

afterEach(() => {
  jest.restoreAllMocks();
});

async function start(withRole = true) {
  const api = await createTestApp({
    PUBLIC_API_BASE_URL: 'https://public.example.test/v1/',
  });
  const tokens = api.app.get(SessionTokenService);

  await api.users.insert({
    id: memberId,
    email: 'member@example.test',
    passwordHash: 'secret-hash',
    status: 'active',
  });

  if (withRole) await assignRole(api.db, memberId, 'user');

  async function cookieFor(id: string) {
    const [access] = await tokens.issue(id, { requestId: randomUUID() });

    return access.split(';')[0];
  }

  const admin = await cookieFor(bootstrapId);
  const member = await cookieFor(memberId);

  function get(id: string, cookie: string, suffix = '') {
    return api.request('/users/' + id + suffix, {
      method: 'GET',
      headers: { cookie },
    });
  }

  return { ...api, get, admin, member, storage: api.app.get(PhotoStorage) };
}

it('returns exactly the same seven fields for self and foreign reads without changing the user or cookies', async () => {
  const { get, member, admin, users, storage } = await start();
  const before = await users.findOneByOrFail({ id: memberId });
  const read = jest.spyOn(storage, 'read');

  for (const cookie of [member, admin]) {
    const response = await get(memberId, cookie);

    expect(response.status).toBe(200);
    expect(response.cookies).toEqual([]);
    expect(response.json()).toEqual({
      id: memberId,
      email: 'member@example.test',
      displayName: null,
      photoUrl: null,
      status: 'active',
      createdAt: before.createdAt.toISOString(),
      updatedAt: before.updatedAt.toISOString(),
    });

    expect((await get(memberId, cookie, '/photo')).status).toBe(404);
  }

  expect(read).not.toHaveBeenCalled();
  expect(await users.findOneByOrFail({ id: memberId })).toEqual(before);
});

it('validates the ID before authentication and checks both rights before either target lookup', async () => {
  const { get, app, db, member, admin } = await start(false);
  const authorize = jest.spyOn(app.get(RbacService), 'authorize');
  const service = app.get(UsersService);
  const profile = jest.spyOn(service, 'profile');
  const photo = jest.spyOn(service, 'photo');
  const log = jest.spyOn(Logger.prototype, 'log');
  const missing = randomUUID();

  for (const path of ['', '/photo']) {
    expect((await get('bad.id', '', path)).status).toBe(400);
    expect((await get('a'.repeat(129), '', path)).status).toBe(400);
    expect((await get('a'.repeat(128), '', path)).status).toBe(401);
    expect((await get(memberId, 'access_token=invalid', path)).status).toBe(
      401,
    );
  }

  expect(authorize).not.toHaveBeenCalled();

  for (const path of ['', '/photo']) {
    expect((await get(memberId, member, path)).status).toBe(403);
    expect((await get(missing, member, path)).status).toBe(403);
  }

  expect(authorize.mock.calls.map((call) => call[2])).toEqual([
    'read',
    'read',
    'read',
    'read',
  ]);

  await assignRole(db, memberId, 'user');

  for (const path of ['', '/photo']) {
    expect((await get(bootstrapId, member, path)).status).toBe(403);
    expect((await get(memberId.toUpperCase(), member, path)).status).toBe(403);
    expect((await get(missing, member, path)).status).toBe(403);
  }

  expect(authorize.mock.calls.slice(-2)).toEqual([
    [memberId, 'users', 'read'],
    [memberId, 'users', 'read_any'],
  ]);
  expect(profile).not.toHaveBeenCalled();
  expect(photo).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain(missing);

  for (const path of ['', '/photo']) {
    expect((await get(missing, admin, path)).status).toBe(404);
    expect((await get('user_42-X', admin, path)).status).toBe(404);
  }
});

it('allows every target status, authenticates only active users and hides photos during and after deletion', async () => {
  const { get, users, storage, member, admin } = await start();
  const read = jest
    .spyOn(storage, 'read')
    .mockImplementation(() =>
      Promise.resolve({ status: 'found', stream: Readable.from([webp]) }),
    );
  const log = jest.spyOn(Logger.prototype, 'log');

  for (const status of userStatuses) {
    await users.update(memberId, {
      status,
      displayName: '  Jose\u0301  ',
      photoKey: key,
    });
    const visible = status !== 'deleting' && status !== 'deleted';
    const profile = await get(memberId, admin);

    expect(profile.status).toBe(200);
    expect(profile.json()).toMatchObject({
      displayName: 'José',
      status,
      photoUrl: visible
        ? 'https://public.example.test/v1/users/' + memberId + '/photo'
        : null,
    });
    expect(profile.text).not.toContain(key);
    expect((await get(memberId, member)).status).toBe(
      status === 'active' ? 200 : 401,
    );

    const photo = await get(memberId, admin, '/photo');

    expect(photo.status).toBe(visible ? 200 : 404);

    if (visible) {
      expect(photo.headers).toMatchObject({
        'content-type': 'image/webp',
        'cache-control': 'private, max-age=300',
        'x-content-type-options': 'nosniff',
      });
      expect(photo.raw).toEqual(webp);
    }

    if (status === 'active')
      expect((await get(memberId, member, '/photo')).raw).toEqual(webp);
  }

  expect(read).toHaveBeenCalledTimes(4);
  expect(read).toHaveBeenCalledWith(key);
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({
      event: 'profile_read',
      actorUserId: bootstrapId,
      targetUserId: memberId,
      operation: 'GET /users/:userId/photo',
      scope: 'foreign',
      result: 200,
    }),
  );

  const audit = JSON.stringify(log.mock.calls);

  for (const value of [
    key,
    'member@example.test',
    'José',
    'secret-hash',
    member,
    admin,
    'public.example.test',
  ]) {
    expect(audit).not.toContain(value);
  }
});

it('distinguishes a missing object from an outage only in the audit log', async () => {
  const { get, users, storage, member } = await start();
  const read = jest.spyOn(storage, 'read');
  const log = jest.spyOn(Logger.prototype, 'log');

  await users.update(memberId, { photoKey: key });

  for (const status of ['not_found', 'unavailable'] as const) {
    read.mockResolvedValueOnce({ status });

    const response = await get(memberId, member, '/photo');

    expect(response.status).toBe(503);
    expect(response.json()).toEqual({ code: 'photo_unavailable' });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'profile_read',
        scope: 'self',
        result: 503,
        reason:
          status === 'not_found' ? 'object_missing' : 'storage_unavailable',
      }),
    );
  }
});

it('shares each per-user quota between profiles and photos and across targets', async () => {
  const { get, member, admin } = await start();

  for (let i = 0; i < 120; i++) {
    expect((await get(bootstrapId, admin)).status).toBe(200);
  }

  expect((await get(bootstrapId, admin, '/photo')).status).toBe(429);

  for (let i = 0; i < 60; i++) {
    expect((await get(memberId, admin)).status).toBe(200);
  }

  expect((await get(randomUUID(), admin, '/photo')).status).toBe(429);
  expect((await get(memberId, member)).status).toBe(200);
});

it('returns 503 when the profile columns or current policy cannot be read', async () => {
  const { db, get, member } = await start();

  await db.query(
    'ALTER TABLE users RENAME COLUMN display_name TO missing_name',
  );
  expect((await get(memberId, member)).status).toBe(503);

  await db.query('DROP TABLE rbac_policy_state');
  expect((await get(memberId, member, '/photo')).status).toBe(503);
});

it('checks display name length in code points and rejects control characters on write', async () => {
  const { users } = await start();

  await users.update(memberId, { displayName: '😀'.repeat(80) });

  for (const displayName of ['   ', '😀'.repeat(81), 'A\nB', 'A\u0085B']) {
    await expect(users.update(memberId, { displayName })).rejects.toThrow(
      'users_display_name_check',
    );
  }

  await users.update(memberId, { displayName: null });
  expect(
    (await users.findOneByOrFail({ id: memberId })).displayName,
  ).toBeNull();
});
