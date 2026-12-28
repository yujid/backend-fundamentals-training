import { randomUUID } from 'node:crypto';
import { expect } from '@jest/globals';
import {
  Controller,
  Get,
  Headers,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Req,
} from '@nestjs/common';
import { SignJWT } from 'jose';
import { ApiError } from '@/core/http/api-error';
import {
  Access,
  type AuthenticatedRequest,
} from '@/core/http/decorators/access.decorator';
import { AuthorizationService } from '@/modules/auth/authorization/services/authorization.service';
import { RbacPolicyService } from '@/modules/rbac/services/rbac-policy.service';
import { RbacService } from '@/modules/rbac/services/rbac.service';
import { UserAction } from '@/modules/users/decorators/user-action.decorator';
import { createTestApp } from './create-test-app';
import { assignRole, bootstrapId, insertAdmin } from './rbac-fixture';

const frontend = 'https://app.example.test';
const actor = randomUUID();
const other = randomUUID();
const lookup = jest.fn((id: string) =>
  id === 'missing' ? null : { ownerId: id === 'mine' ? actor : other },
);

@Controller('documents')
class DocumentsController {
  constructor(private readonly authorization: AuthorizationService) {}

  @Get(':id')
  @Access({ type: 'permission', permission: ' Users ', action: 'READ' })
  read(@Req() request: AuthenticatedRequest, @Param('id') id: string) {
    const resource = lookup(id);

    if (!resource) throw new NotFoundException();

    this.authorization.requireOwner(request, resource.ownerId);

    return { ok: true };
  }

  @Patch(':id')
  @Access({ type: 'permission', permission: 'users', action: 'read' })
  update() {
    throw new ApiError(429, 'operation_limited');
  }

  @Get(':id/status')
  @Access({
    type: 'receipt',
    receipt: 'Deletion-Receipt',
    permission: 'users',
    action: 'delete',
  })
  status(@Headers('deletion-receipt') receipt?: string) {
    if (receipt === undefined) return { via: 'role' };
    if (receipt !== 'valid-receipt') throw new NotFoundException();

    return { via: 'receipt' };
  }

  @Get(':id/receipt')
  @Access({ type: 'receipt', receipt: 'Deletion-Receipt' })
  receipt(@Headers('deletion-receipt') receipt: string) {
    if (receipt !== 'valid-receipt') throw new NotFoundException();

    return { ok: true };
  }

  @Get('owners/:userId/check')
  @UserAction('update', { foreign: 'update_any' })
  checkUpdate() {
    return { ok: true };
  }

  @Get(':id/unknown')
  @Access({ type: 'permission', permission: 'users', action: 'unknown' })
  unknown() {
    return { ok: true };
  }
}

@Controller('invalid')
class InvalidController {
  @Get('missing')
  missing() {
    return 'unexpected';
  }

  @Get('mixed')
  @Access({ type: 'public', permission: 'users', action: 'read' })
  mixed() {
    return 'unexpected';
  }

  @Get('format')
  @Access({ type: 'permission', permission: 'users', action: '*' })
  format() {
    return 'unexpected';
  }

  @Get('missing-target')
  @Access({
    type: 'permission',
    permission: 'users',
    action: 'read',
    foreign: 'read_any',
  })
  missingTarget() {
    return 'unexpected';
  }

  @Get('malformed/:userId')
  @Access({
    type: 'permission',
    permission: 'users',
    action: 'read',
    foreign: '*',
  })
  malformed() {
    return 'unexpected';
  }

  @Get('duplicate')
  @Access({ type: 'permission', permission: 'users', action: 'read' })
  @Access({ type: 'permission', permission: 'users', action: 'delete' })
  duplicate() {
    return 'unexpected';
  }
}

beforeEach(() => lookup.mockClear());
afterEach(() => jest.restoreAllMocks());

async function start(origin?: string, withPolicy = true) {
  const api = await createTestApp(
    { CORS_ORIGIN: origin, RBAC_BOOTSTRAP_ADMIN_USER_ID: bootstrapId },
    [DocumentsController],
    withPolicy,
  );

  await api.users.insert({
    id: actor,
    email: 'actor@example.test',
    passwordHash: 'unused',
    status: 'active',
  });

  const token = await new SignJWT({
    token_use: 'access',
    roles: ['admin'],
    permissions: ['users@read'],
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(actor)
    .setIssuedAt()
    .setExpirationTime('15m')
    .setAudience(api.config.get('JWT_AUDIENCE'))
    .setIssuer(api.config.get('JWT_ISSUER'))
    .sign(Buffer.from(api.config.get('JWT_ACCESS_SECRET')));

  const cookie = 'access_token=' + token;
  const get = (path: string, headers: Record<string, string> = { cookie }) =>
    api.request(path, { method: 'GET', headers });
  const read = (id = 'mine') => get('/documents/' + id);
  const ready = () => get('/health/ready', {});

  return {
    ...api,
    token,
    cookie,
    get,
    read,
    ready,
    rbac: api.app.get(RbacService),
  };
}

it('only accepts the access cookie and checks active status before RBAC', async () => {
  const api = await start();
  const authorize = jest.spyOn(api.rbac, 'authorize');

  const response = await api.get('/documents/mine?access_token=' + api.token, {
    authorization: 'Bearer ' + api.token,
    'x-access-token': api.token,
  });

  expect(response.status).toBe(401);
  expect(response.json()).toEqual({ code: 'invalid_session' });

  await api.users.update(actor, { status: 'blocked' });
  expect((await api.read()).status).toBe(401);
  expect(authorize).not.toHaveBeenCalled();
  expect(lookup).not.toHaveBeenCalled();

  const health = await api.get('/health', { cookie: 'access_token=broken' });
  expect(health.status).toBe(200);
});

it('ignores client roles, checks the resource only after permission and reloads assignments without a new JWT', async () => {
  const api = await start();
  expect((await api.ready()).status).toBe(200);

  const denied = await api.get('/documents/mine?permission=users&action=read', {
    cookie: api.cookie,
    'x-role': 'admin',
  });

  expect(denied.status).toBe(403);
  expect(denied.json()).toEqual({ code: 'permission_denied' });
  expect((await api.read('missing')).status).toBe(403);
  expect(lookup).not.toHaveBeenCalled();

  await assignRole(api.db, actor, 'user');
  const allowed = await api.read();

  expect(allowed.status).toBe(200);
  expect(allowed.cookies).toEqual([]);
  expect(allowed.json()).toEqual({ ok: true });
  expect((await api.read('missing')).status).toBe(404);

  const forbidden = await api.read('other');
  expect(forbidden.status).toBe(403);
  expect(forbidden.json()).toEqual({ code: 'ownership_denied' });

  await api.db.transaction(async (manager) => {
    await manager.query('DELETE FROM user_roles WHERE user_id = $1', [actor]);
    await manager.query('UPDATE rbac_policy_state SET version=version+1');
  });

  expect((await api.read()).status).toBe(403);
  expect(lookup).toHaveBeenCalledTimes(3);
});

it('uses only the declared receipt header, otherwise requires the exact action', async () => {
  const api = await start();
  const url = '/documents/mine/status';
  const authorize = jest.spyOn(api.rbac, 'authorize');

  const receipt = await api.get(url, {
    'deletion-receipt': 'valid-receipt',
    cookie: 'access_token=invalid',
  });

  expect(receipt.json()).toEqual({ via: 'receipt' });
  expect((await api.get(url, { 'deletion-receipt': '' })).status).toBe(404);

  expect(
    (await api.get('/documents/mine', { 'deletion-receipt': 'valid-receipt' }))
      .status,
  ).toBe(401);
  expect((await api.get(url, {})).status).toBe(401);
  expect(authorize).not.toHaveBeenCalled();

  expect((await api.get(url)).status).toBe(403);

  await assignRole(api.db, actor, 'user');
  expect((await api.get(url)).json()).toEqual({ via: 'role' });
  expect((await api.get('/documents/mine/unknown')).status).toBe(403);
});

it('requires a receipt when there is no permission fallback', async () => {
  const api = await start();
  const url = '/documents/mine/receipt';

  expect((await api.get(url)).status).toBe(503);
  expect(
    (await api.get(url, { 'deletion-receipt': 'valid-receipt' })).status,
  ).toBe(200);
});

it('checks session, then CSRF, then permission, and preserves business errors', async () => {
  const api = await start(frontend);
  const authorize = jest.spyOn(api.rbac, 'authorize');

  const patch = (headers: Record<string, string>, rawBody?: string) =>
    api.request('/documents/mine', { method: 'PATCH', headers, rawBody });
  const correct = {
    cookie: api.cookie,
    origin: frontend,
    'x-csrf-protection': '1',
  };

  expect((await patch({ origin: 'https://foreign.test' }, '{')).status).toBe(
    401,
  );

  for (const headers of [
    { cookie: api.cookie },
    { cookie: api.cookie, origin: frontend },
    { ...correct, origin: 'https://foreign.test' },
  ]) {
    const rejected = await patch(headers as Record<string, string>);
    expect(rejected.status).toBe(403);
    expect(rejected.json()).toEqual({ code: 'csrf_rejected' });
  }

  expect(authorize).not.toHaveBeenCalled();

  expect((await patch(correct, '{')).json()).toEqual({
    code: 'permission_denied',
  });
  expect(authorize).toHaveBeenCalledWith(actor, 'users', 'read');

  await assignRole(api.db, actor, 'user');
  expect((await patch(correct, '{')).status).toBe(400);

  const result = await patch(correct);
  expect(result.status).toBe(429);
  expect(result.json()).toEqual({ code: 'operation_limited' });
});

it('answers preflight only for the configured origin, route method and headers', async () => {
  const api = await start(frontend);
  expect((await api.ready()).status).toBe(200);

  const preflight = (origin: string, method: string, headers: string) =>
    api.request('/documents/mine', {
      method: 'OPTIONS',
      headers: {
        origin,
        'access-control-request-method': method,
        'access-control-request-headers': headers,
      },
    });

  const accepted = await preflight(
    frontend,
    'PATCH',
    'content-type, X-CSRF-Protection',
  );

  expect(accepted.status).toBe(204);
  expect(accepted.headers['access-control-allow-origin']).toBe(frontend);
  expect(accepted.headers['access-control-allow-credentials']).toBe('true');

  expect((await preflight(frontend, 'DELETE', 'content-type')).status).toBe(
    403,
  );
  expect((await preflight(frontend, 'GET', 'X-Role')).status).toBe(403);
  expect(
    (await preflight('https://other.test', 'GET', 'content-type')).status,
  ).toBe(403);
});

it('fails closed until the initial policy is available, then recovers', async () => {
  const api = await start(undefined, false);

  expect((await api.ready()).status).toBe(503);
  expect((await api.get('/health')).status).toBe(200);

  const result = await api.read();
  expect(result.status).toBe(503);
  expect(result.json()).toEqual({ code: 'authorization_unavailable' });
  expect(lookup).not.toHaveBeenCalled();

  await insertAdmin(api.db);
  await api.app.get(RbacPolicyService).bootstrap();

  expect((await api.ready()).status).toBe(200);
  expect((await api.read()).status).toBe(200);
});

it('never reuses old grants when the version or refreshed snapshot cannot be read', async () => {
  const api = await start();
  await assignRole(api.db, actor, 'user');
  expect((await api.read()).status).toBe(200);

  await api.db.query('ALTER TABLE rbac_policy_state RENAME TO offline_state');
  expect((await api.read()).status).toBe(503);

  await api.db.query(
    'ALTER TABLE offline_state RENAME TO rbac_policy_state; UPDATE rbac_policy_state SET version=version+1; ALTER TABLE grants RENAME TO offline_grants',
  );

  const failed = await api.read();
  expect(failed.status).toBe(503);
  expect(failed.json()).toEqual({ code: 'authorization_unavailable' });
  expect((await api.ready()).status).toBe(503);
  expect(lookup).toHaveBeenCalledTimes(1);

  await api.db.query('ALTER TABLE offline_grants RENAME TO grants');
  expect((await api.read()).status).toBe(200);
});

it('distinguishes a users database failure from an invalid session', async () => {
  const api = await start();
  const authorize = jest.spyOn(api.rbac, 'authorize');

  await api.db.query('ALTER TABLE users RENAME TO unavailable_users');
  const result = await api.read();

  expect(result.status).toBe(503);
  expect(result.json()).toEqual({ code: 'authorization_unavailable' });
  expect(authorize).not.toHaveBeenCalled();
  expect(lookup).not.toHaveBeenCalled();
});

it('uses the foreign action declared on the route only for another user', async () => {
  const api = await start();
  await assignRole(api.db, actor, 'user');

  const authorize = jest.spyOn(api.rbac, 'authorize');
  const check = (id: string) => api.get('/documents/owners/' + id + '/check');

  expect((await check(actor)).status).toBe(200);
  expect(authorize.mock.calls).toEqual([[actor, 'users', 'update']]);

  authorize.mockClear();

  expect((await check(other)).status).toBe(403);
  expect(authorize.mock.calls).toEqual([
    [actor, 'users', 'update'],
    [actor, 'users', 'update_any'],
  ]);
});

it('invalid declarations fail readiness and cannot invoke the handler', async () => {
  const { request } = await createTestApp({}, [InvalidController]);

  for (const path of [
    '/health/ready',
    '/invalid/missing',
    '/invalid/mixed',
    '/invalid/format',
    '/invalid/duplicate',
    '/invalid/missing-target',
    '/invalid/malformed/target',
  ]) {
    const result = await request(path, { method: 'GET' });
    expect(result.status).toBe(503);
    expect(result.json()).toEqual({ code: 'authorization_unavailable' });
  }
});

it('describes access-cookie security only on routes that require it', async () => {
  const api = await start();
  const doc = (await api.get('/openapi.json')).json();

  expect(doc).toHaveProperty(
    ['paths', '/documents/{id}', 'get', 'security'],
    [{ access_token: [] }],
  );
  expect(doc).not.toHaveProperty(['paths', '/auth/login', 'post', 'security']);
  expect(doc).toHaveProperty(
    ['components', 'securitySchemes', 'access_token', 'name'],
    'access_token',
  );
});

it('audits the server operation and decision without resource data or cookies', async () => {
  const api = await start();
  const log = jest.spyOn(Logger.prototype, 'log');

  await assignRole(api.db, actor, 'user');
  await api.read('private-document');

  expect(log).toHaveBeenCalledWith({
    event: 'authorization',
    requestId: expect.any(String),
    actorUserId: actor,
    operation: 'GET /documents/:id',
    permission: 'users',
    action: 'read',
    version: '2',
    result: 'ownership_denied',
  });

  const entries = JSON.stringify(log.mock.calls);
  expect(entries).not.toContain('private-document');
  expect(entries).not.toContain(api.token);
});

it('does not repeat or deny the operation when the audit sink fails', async () => {
  const api = await start();
  await assignRole(api.db, actor, 'user');

  const fallback = jest
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {
    throw new Error('audit offline');
  });

  expect((await api.read()).status).toBe(200);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(fallback).toHaveBeenCalled();
  expect((await api.ready()).status).toBe(503);
});
