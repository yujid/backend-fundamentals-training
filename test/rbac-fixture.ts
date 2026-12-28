import { randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';
import { User } from '@/modules/users/entities/user.entity';

export const bootstrapId = randomUUID();

export async function insertAdmin(db: DataSource) {
  await db.manager.insert(User, {
    id: bootstrapId,
    email: 'admin@example.test',
    passwordHash: 'unused',
    status: 'active',
  });
}

export async function assignRole(
  db: DataSource,
  userId: string,
  role: 'user' | 'admin',
) {
  await db.transaction(async (manager) => {
    await manager.query(
      'INSERT INTO user_roles (user_id,role_id) SELECT $1,id FROM roles WHERE name=$2',
      [userId, role],
    );

    await manager.query('UPDATE rbac_policy_state SET version=version+1');
  });
}
