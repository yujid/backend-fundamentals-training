import { randomBytes, randomUUID } from 'node:crypto';
import { expect } from '@jest/globals';
import { UsersService } from '@/modules/users/services/users.service';
import { profileApp } from './profile-fixture';
import { assignRole, bootstrapId } from './rbac-fixture';

it('normalizes only supplied fields and preserves updatedAt for no-ops', async () => {
  const { patch, admin, memberId } = await profileApp();
  const result = await patch({ displayName: '\u0085 Jose\u0301  Lee\u00a0' });
  expect(result.status).toBe(200);
  expect(result.json()).toEqual({
    id: memberId,
    displayName: 'José  Lee',
    email: 'member@example.test',
    photoUrl: null,
    status: 'active',
    createdAt: expect.any(String),
    updatedAt: expect.any(String),
  });

  const same = await patch(
    {
      displayName: 'José  Lee',
      email: '  MEMBER@Example.test ',
      status: 'active',
    },
    admin,
  );
  expect(same.json()).toEqual(result.json());
  expect((await patch({ displayName: '😀'.repeat(80) })).status).toBe(200);
  expect((await patch({ displayName: null })).json()).toMatchObject({
    displayName: null,
  });
});

it('rejects repeated, unknown, read-only and invalid fields without partial writes', async () => {
  const { patch, request, path, member, admin, users, memberId } =
    await profileApp();
  for (const payload of [
    {},
    null,
    [],
    { displayName: '' },
    { displayName: '  ' },
    { displayName: 123 },
    { displayName: 'x\u0099y' },
    { displayName: 'x'.repeat(81) },
    { email: null },
    { email: 'broken' },
    { status: null },
    { status: 'pending' },
    { status: 'deleted' },
    { status: 'deleting' },
    { displayName: 'ok', role: 'admin' },
    { photoUrl: 'url' },
  ]) {
    expect((await patch(payload, admin)).status).toBe(400);
  }

  for (const rawBody of [
    '{"displayName":"old","displayName":"new"}',
    '{"displayName":"old","display\\u004eame":"new"}',
  ]) {
    expect(
      (
        await request(path, {
          method: 'PATCH',
          rawBody,
          headers: { cookie: member },
        })
      ).status,
    ).toBe(400);
  }

  expect(
    (await users.findOneByOrFail({ id: memberId })).displayName,
  ).toBeNull();
});

it('authorizes before target lookup and reserves status and direct email even on self', async () => {
  const { app, patch, member, admin, memberId, users } = await profileApp();
  const lookup = jest.spyOn(app.get(UsersService), 'editableProfile');
  expect((await patch({ email: 'me@example.test' })).status).toBe(403);
  expect((await patch({ status: 'active' })).status).toBe(403);
  expect((await patch({ displayName: 'x' }, member, randomUUID())).status).toBe(
    403,
  );
  expect(lookup).not.toHaveBeenCalled();
  expect((await patch({ displayName: 'x' }, admin, 'not_found')).status).toBe(
    404,
  );

  for (const status of ['pending', 'deleting', 'deleted'] as const) {
    await users.update(memberId, { status });
    expect((await patch({ status: 'active' }, admin)).status).toBe(409);
  }
  expect(
    (
      await patch({ email: 'ADMIN+new@example.test' }, admin, bootstrapId)
    ).json(),
  ).toMatchObject({ email: 'admin+new@example.test' });
});

it('blocks sessions, cancels both challenges and preserves the last active manager', async () => {
  const {
    email,
    changes,
    admin,
    logins,
    patch,
    memberId,
    member,
    request,
    path,
  } = await profileApp();
  const id = randomUUID();
  await logins.insert({
    id,
    userId: memberId,
    method: 'otp',
    secretHash: randomBytes(32),
    lastSentAt: new Date(),
  });
  expect((await email({ newEmail: 'pending@example.test' })).status).toBe(202);
  expect(
    (await patch({ status: 'blocked' }, admin, bootstrapId)).json(),
  ).toEqual({ code: 'last_rbac_admin' });

  expect(
    (await patch({ displayName: 'Test', status: 'blocked' }, admin)).json(),
  ).toMatchObject({ displayName: 'Test', status: 'blocked' });
  expect((await logins.findOneByOrFail({ id })).consumedReason).toBe(
    'user_inactive',
  );
  expect(
    (await changes.findOneByOrFail({ userId: memberId })).consumedReason,
  ).toBe('user_inactive');
  expect(
    (await request(path, { method: 'GET', headers: { cookie: member } }))
      .status,
  ).toBe(401);
  expect(
    (await request('/auth/refresh', { headers: { cookie: member } })).status,
  ).toBe(401);
  expect((await patch({ status: 'active' }, admin)).status).toBe(200);
});

it('serializes competing blocks of two administrators', async () => {
  const { patch, admin, memberId, db } = await profileApp();
  await assignRole(db, memberId, 'admin');
  const results = await Promise.all([
    patch({ status: 'blocked' }),
    patch({ status: 'blocked' }, admin, bootstrapId),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
});

it('shares the 30 per hour limit across PATCH and photo changes', async () => {
  const { patch, path, request, member } = await profileApp();
  for (let i = 0; i < 30; i++)
    expect((await patch({ displayName: null })).status).toBe(200);
  expect(
    (
      await request(path + '/photo', {
        method: 'DELETE',
        headers: { cookie: member },
      })
    ).status,
  ).toBe(429);
});

it('requires CSRF protection across origins and preserves concurrent edits to different fields', async () => {
  const origin = 'https://app.example.test';
  const { request, path, member, admin, users, memberId } = await profileApp({
    CORS_ORIGIN: origin,
  });
  const send = (cookie: string, payload: unknown) =>
    request(path, {
      method: 'PATCH',
      headers: { origin, cookie, 'x-csrf-protection': '1' },
      payload,
    });

  const denied = await request(path, {
    method: 'PATCH',
    headers: { origin, cookie: member },
    payload: { displayName: 'test' },
  });
  expect(denied.json()).toEqual({ code: 'csrf_rejected' });

  const responses = await Promise.all([
    send(member, { displayName: 'Updated' }),
    send(admin, { email: 'updated@example.test' }),
  ]);

  expect(responses.map((r) => r.status)).toEqual([200, 200]);
  expect(await users.findOneByOrFail({ id: memberId })).toMatchObject({
    email: 'updated@example.test',
    displayName: 'Updated',
  });
});
