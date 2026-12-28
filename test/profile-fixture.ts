import { randomUUID } from 'node:crypto';
import type { Config } from '@/core/config/config.types';
import { SessionTokenService } from '@/modules/auth/authentication/services/session-token.service';
import { EmailChangeChallenge } from '@/modules/users/entities/email-change-challenge.entity';
import { createTestApp } from './create-test-app';
import { assignRole, bootstrapId } from './rbac-fixture';

export async function profileApp(config: Partial<Config> = {}) {
  const api = await createTestApp(config);
  const tokens = api.app.get(SessionTokenService);
  const memberId = randomUUID();

  await api.users.insert({
    id: memberId,
    email: 'member@example.test',
    passwordHash: 'unused',
    status: 'active',
  });
  await assignRole(api.db, memberId, 'user');

  async function session(id: string) {
    const cookies = await tokens.issue(id, { requestId: randomUUID() });
    return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
  }

  const member = await session(memberId);
  const admin = await session(bootstrapId);
  const path = '/users/' + memberId;
  const patch = (payload: unknown, cookie = member, id: string = memberId) =>
    api.request('/users/' + id, {
      method: 'PATCH',
      headers: { cookie },
      payload,
    });

  const email = (
    payload: unknown,
    operation = '',
    cookie = member,
    id: string = memberId,
  ) =>
    api.request('/users/' + id + '/email-change' + operation, {
      headers: { cookie },
      payload,
    });

  return {
    ...api,
    member,
    admin,
    memberId,
    path,
    patch,
    email,
    changes: api.db.getRepository(EmailChangeChallenge),
  };
}
