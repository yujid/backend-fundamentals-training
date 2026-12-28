import type { EntityManager } from 'typeorm';
import { ApiError } from '@/core/http/api-error';
import { PolicyState } from './entities/policy-state.entity';

// Serialize writers so two administrators cannot concurrently remove each other.
export async function lockPolicy(manager: EntityManager) {
  const state = await manager.findOne(PolicyState, {
    where: { id: 1 },
    lock: { mode: 'pessimistic_write' },
  });

  if (!state) throw new ApiError(503, 'authorization_unavailable');

  return state;
}

export async function requireAdmin(manager: EntityManager, excluding?: string) {
  const admins = await manager.query<{ user_id: string }[]>(
    `
    SELECT ur.user_id
    FROM user_roles ur
    JOIN users u ON u.id = ur.user_id AND u.status = 'active'
    JOIN grants g ON g.role_id = ur.role_id
    JOIN permissions p ON p.id = g.permission_id AND p.name = 'rbac'
    JOIN permission_actions a ON a.permission_id = p.id AND a.name = 'manage'
    WHERE ($1::uuid IS NULL OR u.id <> $1) AND (g.all_actions OR EXISTS (
      SELECT 1 FROM grant_actions ga
      WHERE ga.grant_id = g.id AND ga.permission_action_id = a.id
    ))
    LIMIT 1
  `,
    [excluding ?? null],
  );

  if (!admins.length) throw new ApiError(409, 'last_rbac_admin');
}
