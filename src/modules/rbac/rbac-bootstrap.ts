import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import {
  Grant,
  GrantAction,
  Permission,
  PermissionAction,
  Role,
  UserRole,
} from './rbac.entity';

export async function seedPolicy(db: EntityManager, adminId: string) {
  const admin = randomUUID();
  const user = randomUUID();
  const rbac = randomUUID();
  const users = randomUUID();

  await db.insert(Role, [
    { id: admin, name: 'admin' },
    { id: user, name: 'user' },
  ]);
  await db.insert(Permission, [
    { id: rbac, name: 'rbac' },
    { id: users, name: 'users' },
  ]);

  const manage = randomUUID();
  const ownActions = ['read', 'update', 'delete'].map((name) => ({
    id: randomUUID(),
    permissionId: users,
    name,
  }));

  await db.insert(PermissionAction, [
    { id: manage, permissionId: rbac, name: 'manage' },
    ...ownActions,
    ...['read_any', 'update_any', 'delete_any', 'list'].map((name) => ({
      id: randomUUID(),
      permissionId: users,
      name,
    })),
  ]);

  const adminGrant = randomUUID();
  const userGrant = randomUUID();

  await db.insert(Grant, [
    { id: adminGrant, roleId: admin, permissionId: rbac, allActions: false },
    { id: randomUUID(), roleId: admin, permissionId: users, allActions: true },
    { id: userGrant, roleId: user, permissionId: users, allActions: false },
  ]);

  await db.insert(GrantAction, [
    { grantId: adminGrant, permissionActionId: manage },
    ...ownActions.map((action) => ({
      grantId: userGrant,
      permissionActionId: action.id,
    })),
  ]);

  await db.insert(UserRole, { userId: adminId, roleId: admin });

  await db.query(
    `
    INSERT INTO user_roles (user_id, role_id)
    SELECT id, $1 FROM users
    WHERE status <> 'pending'
      AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = users.id)
  `,
    [user],
  );
}
