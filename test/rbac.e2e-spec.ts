import { randomUUID } from 'node:crypto';
import { expect } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { SessionTokenService } from '@/modules/auth/authentication/services/session-token.service';
import type { GrantResponse } from '@/modules/rbac/dto/grant.dto';
import type { PermissionResponse } from '@/modules/rbac/dto/permission.dto';
import type { RoleResponse } from '@/modules/rbac/dto/role.dto';
import { PolicyState } from '@/modules/rbac/entities/policy-state.entity';
import { UserRole } from '@/modules/rbac/entities/user-role.entity';
import { RbacPolicyService } from '@/modules/rbac/services/rbac-policy.service';
import { RbacService } from '@/modules/rbac/services/rbac.service';
import { createTestApp, otp } from './create-test-app';
import { bootstrapId } from './rbac-fixture';

const userId = randomUUID();
const userPath = 'users/' + userId + '/roles';
const adminPath = 'users/' + bootstrapId + '/roles';

afterEach(() => {
  jest.restoreAllMocks();
});

async function start(confirm = false) {
  const api = await createTestApp({
    REGISTRATION_EMAIL_CONFIRMATION_ENABLED: confirm,
  });
  const tokens = api.app.get(SessionTokenService);
  const policy = api.app.get(RbacPolicyService);
  const rbac = api.app.get(RbacService);

  await api.users.insert({
    id: userId,
    email: 'member@example.test',
    passwordHash: 'unused',
    status: 'active',
  });

  async function cookieFor(id: string) {
    const [access] = await tokens.issue(id, { requestId: randomUUID() });

    return access.split(';')[0];
  }

  const adminCookie = await cookieFor(bootstrapId);
  const memberCookie = await cookieFor(userId);

  const call = (
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    path: string,
    payload?: unknown,
    cookie = adminCookie,
  ) =>
    api.request('/admin/rbac/' + path, {
      method,
      headers: { cookie },
      payload,
    });

  async function list<T>(path: string) {
    const response = await call('GET', path);

    expect(response.status).toBe(200);

    return response.json<T[]>();
  }

  const [admin, user] = await list<RoleResponse>('roles');
  const [rbacPermission, usersPermission] =
    await list<PermissionResponse>('permissions');
  const setRoles = (roleIds: string[]) => call('PUT', userPath, { roleIds });
  const version = async () =>
    (await api.db.manager.findOneByOrFail(PolicyState, { id: 1 })).version;
  const can = async (permission: string, action: string) =>
    (await rbac.authorize(userId, permission, action)).allowed;

  return {
    ...api,
    call,
    list,
    admin,
    user,
    usersPermission,
    rbacPermission,
    policy,
    memberCookie,
    setRoles,
    version,
    can,
  };
}

it('bootstraps once, keeps role removals and checks management access before input and lookup', async () => {
  const api = await start();

  expect([api.admin.name, api.user.name]).toEqual(['admin', 'user']);
  expect(api.rbacPermission.actions).toEqual(['manage']);
  expect(api.usersPermission.actions).toEqual([
    'delete',
    'delete_any',
    'list',
    'read',
    'read_any',
    'update',
    'update_any',
  ]);
  expect((await api.call('GET', adminPath)).json()).toEqual({
    userId: bootstrapId,
    roleIds: [api.admin.id],
  });
  expect(await api.version()).toBe('1');

  expect((await api.call('GET', 'roles', undefined, '')).status).toBe(401);
  expect(
    (await api.call('PUT', 'roles/bad-id', {}, api.memberCookie)).status,
  ).toBe(403);
  const missingUser = 'users/' + randomUUID() + '/roles';
  const denied = await api.call(
    'GET',
    missingUser,
    undefined,
    api.memberCookie,
  );

  expect(denied.status).toBe(403);
  expect((await api.call('GET', missingUser)).status).toBe(404);

  await api.setRoles([api.user.id]);
  expect(await api.can('users', 'read')).toBe(true);
  expect(await api.can('users', 'read_any')).toBe(false);

  await api.setRoles([]);
  await api.policy.bootstrap();

  expect((await api.call('GET', userPath)).json()).toEqual({
    userId,
    roleIds: [],
  });
  expect(await api.version()).toBe('3');
  expect(await api.can('users', 'read')).toBe(false);
});

it('normalizes and fully replaces roles and rejects duplicate or referenced records', async () => {
  const api = await start();
  const created = await api.call('POST', 'roles', {
    name: ' Editor ',
    description: '  Can edit  ',
  });

  expect(created.status).toBe(201);
  expect(created.json()).toEqual({
    id: expect.any(String),
    createdAt: expect.any(String),
    updatedAt: expect.any(String),
    name: 'editor',
    description: 'Can edit',
  });
  const { id } = created.json<RoleResponse>();
  const path = 'roles/' + id;

  expect((await api.call('POST', 'roles', { name: 'EDITOR' })).status).toBe(
    409,
  );
  expect((await api.call('PUT', path, { name: 'user' })).status).toBe(409);
  expect(
    (await api.call('PUT', path, { name: 'writer' })).json(),
  ).toMatchObject({ name: 'writer', description: null });

  await api.setRoles([id]);
  expect((await api.call('DELETE', path)).status).toBe(409);

  await api.setRoles([]);
  const deleted = await api.call('DELETE', path);

  expect(deleted.status).toBe(204);
  expect(deleted.text).toBe('');
  expect((await api.call('DELETE', path)).status).toBe(404);
  expect((await api.call('PUT', path, { name: 'editor' })).status).toBe(404);
  expect((await api.call('DELETE', 'roles/' + api.user.id)).status).toBe(409);
});

it('combines roles, distinguishes explicit and future actions and rolls back referenced action removal', async () => {
  const api = await start();
  const role = (
    await api.call('POST', 'roles', { name: 'reviewer' })
  ).json<RoleResponse>();
  const permission = (
    await api.call('POST', 'permissions', {
      name: ' Articles ',
      actions: [' Read ', 'EDIT'],
    })
  ).json<PermissionResponse>();
  const path = 'permissions/' + permission.id;
  const pair = { roleId: role.id, permissionId: permission.id };

  expect(permission).toMatchObject({
    name: 'articles',
    actions: ['edit', 'read'],
  });
  expect(
    (
      await api.call('POST', 'permissions', {
        name: 'ARTICLES',
        actions: ['read'],
      })
    ).status,
  ).toBe(409);
  expect(
    (await api.call('POST', 'grants', { ...pair, actions: ['unknown'] }))
      .status,
  ).toBe(400);

  const result = await api.call('POST', 'grants', {
    ...pair,
    actions: [' READ '],
  });
  expect(result.status).toBe(201);
  const grant = result.json<GrantResponse>();
  const grantPath = 'grants/' + grant.id;

  expect(grant).toMatchObject({
    ...pair,
    allActions: false,
    actions: ['read'],
  });
  expect((await api.call('POST', 'grants', pair)).status).toBe(409);
  expect((await api.call('DELETE', path)).status).toBe(409);

  await api.setRoles([api.user.id, role.id]);
  expect(await api.can('users', 'read')).toBe(true);
  expect(await api.can('articles', 'read')).toBe(true);
  expect(await api.can('articles', 'edit')).toBe(false);

  const version = await api.version();
  const conflict = await api.call('PUT', path, {
    name: 'renamed',
    actions: ['edit'],
  });

  expect(conflict.status).toBe(409);
  expect(await api.version()).toBe(version);
  expect(await api.list<PermissionResponse>('permissions')).toContainEqual(
    permission,
  );

  const update = (actions: string[]) =>
    api.call('PUT', path, { name: 'articles', actions });
  expect((await update(['read', 'publish'])).status).toBe(200);
  expect(await api.can('articles', 'publish')).toBe(false);

  expect((await api.call('PUT', grantPath, pair)).json()).toMatchObject({
    allActions: true,
    actions: [],
  });
  expect((await update(['archive', 'publish'])).status).toBe(200);
  expect(await api.can('articles', 'archive')).toBe(true);
  expect(await api.can('articles', 'read')).toBe(false);

  expect(
    (await api.call('PUT', grantPath, { ...pair, actions: ['publish'] }))
      .status,
  ).toBe(200);
  expect(await api.can('articles', 'archive')).toBe(false);
  expect((await api.call('DELETE', grantPath)).status).toBe(204);
  expect(await api.can('articles', 'publish')).toBe(false);
  expect((await api.call('DELETE', path)).status).toBe(204);
});

it('rejects invalid input and missing references without changing policy', async () => {
  const api = await start();
  const pair = { roleId: api.user.id, permissionId: api.usersPermission.id };

  for (const body of [
    { name: '' },
    { name: '1bad' },
    { name: 'a'.repeat(65) },
    { name: 'role', description: 'a'.repeat(501) },
    { name: 'role', extra: 1 },
  ]) {
    expect((await api.call('POST', 'roles', body)).status).toBe(400);
  }

  for (const actions of [
    [],
    ['edit', ' EDIT '],
    ['*'],
    [1],
    null,
    Array.from({ length: 65 }, (_, i) => 'a' + i),
  ]) {
    expect(
      (await api.call('POST', 'permissions', { name: 'articles', actions }))
        .status,
    ).toBe(400);
  }

  expect(
    (await api.call('POST', 'grants', { ...pair, actions: ['read', ' READ '] }))
      .status,
  ).toBe(400);
  expect(
    (await api.call('POST', 'grants', { ...pair, roleId: randomUUID() }))
      .status,
  ).toBe(404);
  expect(
    (await api.call('POST', 'grants', { ...pair, permissionId: randomUUID() }))
      .status,
  ).toBe(404);
  expect((await api.call('PUT', 'grants/' + randomUUID(), pair)).status).toBe(
    404,
  );
  expect((await api.call('DELETE', 'roles/bad')).status).toBe(400);
  expect(
    (await api.setRoles([api.user.id, api.user.id.toUpperCase()])).status,
  ).toBe(400);
  expect((await api.setRoles([randomUUID()])).status).toBe(404);
  expect(await api.version()).toBe('1');
});

it('protects the last manager across permission, grant and user changes', async () => {
  const api = await start();
  const grants = await api.list<GrantResponse>('grants');
  const grant = grants.find((g) => g.permissionId === api.rbacPermission.id)!;
  const path = 'grants/' + grant.id;

  expect((await api.call('PUT', adminPath, { roleIds: [] })).status).toBe(409);
  expect((await api.call('DELETE', path)).status).toBe(409);
  expect(
    (
      await api.call('PUT', path, {
        roleId: api.user.id,
        permissionId: api.rbacPermission.id,
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await api.call('PUT', 'permissions/' + api.rbacPermission.id, {
        name: 'other',
        actions: ['manage'],
      })
    ).status,
  ).toBe(409);
  expect(await api.version()).toBe('1');

  await api.setRoles([api.user.id]);
  const second = await api.call('POST', 'grants', {
    roleId: api.user.id,
    permissionId: api.rbacPermission.id,
    actions: [],
  });

  expect(second.json()).toMatchObject({ allActions: true, actions: [] });
  expect(
    (await api.call('GET', 'roles', undefined, api.memberCookie)).status,
  ).toBe(200);
  expect((await api.call('DELETE', path)).status).toBe(204);
  expect((await api.call('GET', 'roles')).status).toBe(403);
  expect(
    (await api.call('GET', 'roles', undefined, api.memberCookie)).status,
  ).toBe(200);
});

it('serializes concurrent removal of the final two managers', async () => {
  const api = await start();
  await api.setRoles([api.admin.id]);

  const responses = await Promise.all([
    api.call('PUT', adminPath, { roleIds: [] }),
    api.call('PUT', userPath, { roleIds: [] }, api.memberCookie),
  ]);

  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await api.version()).toBe('3');
});

it('assigns the default role on immediate activation and rolls back if it is missing', async () => {
  const api = await start();
  const register = (email: string) =>
    api.request('/auth/register', {
      payload: { email, password: 'example123' },
    });

  const created = await register('normal@example.test');
  expect(created.status).toBe(201);

  const { id } = created.json<{ id: string }>();
  expect((await api.call('GET', 'users/' + id + '/roles')).json()).toEqual({
    userId: id,
    roleIds: [api.user.id],
  });
  expect(await api.version()).toBe('2');

  await api.call('PUT', 'roles/' + api.user.id, { name: 'renamed' });
  expect((await register('rollback@example.test')).status).toBe(503);
  expect(await api.db.manager.countBy(UserRole, { userId: id })).toBe(1);
  expect(await api.users.existsBy({ email: 'rollback@example.test' })).toBe(
    false,
  );
});

it('waits for confirmation to assign user and does not duplicate the role on retry', async () => {
  const api = await start(true);
  const email = 'pending@example.test';
  const registration = await api.request('/auth/register', {
    payload: { email, password: 'example123' },
  });
  const { attemptId } = registration.json<{ attemptId: string }>();
  const { id } = await api.users.findOneByOrFail({ email });
  const roles = () => api.db.manager.findBy(UserRole, { userId: id });

  expect(await roles()).toEqual([]);
  expect(await api.version()).toBe('1');

  const confirm = () =>
    api.request('/auth/register/confirm', {
      payload: { attemptId, code: otp(api.mailbox[0]) },
    });
  expect((await confirm()).status).toBe(200);
  expect((await confirm()).status).toBe(400);
  expect(await roles()).toEqual([{ userId: id, roleId: api.user.id }]);
  expect(await api.version()).toBe('2');
});

it('keeps the committed change while a policy reload is unavailable', async () => {
  const api = await start();

  expect((await api.setRoles([api.admin.id])).status).toBe(200);
  await api.db.query('ALTER TABLE grant_actions RENAME TO offline_actions');

  const failed = await api.call('GET', 'roles', undefined, api.memberCookie);

  expect(failed.status).toBe(503);
  expect(failed.json()).toEqual({ code: 'authorization_unavailable' });

  await api.db.query('ALTER TABLE offline_actions RENAME TO grant_actions');

  expect(
    (await api.call('GET', 'roles', undefined, api.memberCookie)).status,
  ).toBe(200);
  expect(await api.version()).toBe('2');
});

it('audits both successful and rejected changes without request bodies', async () => {
  const api = await start();
  const log = jest.spyOn(Logger.prototype, 'log');
  const body = { name: 'editor', description: 'private-description' };

  const created = await api.call('POST', 'roles', body);
  await api.call('POST', 'roles', body);

  for (const status of [201, 409]) {
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        event: 'rbac_admin',
        actorUserId: bootstrapId,
        entity: 'role',
        version: '2',
        result: status,
      }),
    );
  }

  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({ entityId: created.json<RoleResponse>().id }),
  );
  expect(JSON.stringify(log.mock.calls)).not.toContain(body.description);
});
