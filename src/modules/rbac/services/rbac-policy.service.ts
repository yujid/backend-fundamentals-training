import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { runOnTransactionCommit, Transactional } from 'typeorm-transactional';
import { AuditService } from '@/core/audit/audit.service';
import { ConfigService } from '@/core/config/config.service';
import { ApiError } from '@/core/http/api-error';
import { UsersService } from '@/modules/users/services/users.service';
import { GrantAction } from '../entities/grant-action.entity';
import { Grant } from '../entities/grant.entity';
import { PermissionAction } from '../entities/permission-action.entity';
import { Permission } from '../entities/permission.entity';
import { PolicyState } from '../entities/policy-state.entity';
import { Role } from '../entities/role.entity';
import { UserRole } from '../entities/user-role.entity';
import { lockPolicy, requireAdmin } from '../management-policy';

export interface PolicyChange {
  policyVersion?: string;
  rbacEntityId?: string;
}

@Injectable()
export class RbacPolicyService {
  constructor(
    private readonly db: DataSource,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  @Transactional()
  async bootstrap() {
    const adminId = this.config.get('RBAC_BOOTSTRAP_ADMIN_USER_ID');

    if (!adminId) return;

    const state = await lockPolicy(this.db.manager);

    if (state.version !== '0') return;

    const manager = this.db.manager;

    if ((await manager.exists(Role)) || (await manager.exists(Permission)))
      return;

    if ((await this.users.findStatus(adminId))?.status !== 'active') {
      this.audit.write({
        event: 'rbac_bootstrap',
        result: 'active_admin_required',
      });
      return;
    }

    await this.seedPolicy(adminId);
    await this.bumpVersion(state);
  }

  private async seedPolicy(adminId: string) {
    const manager = this.db.manager;
    const admin = randomUUID();
    const user = randomUUID();
    const rbac = randomUUID();
    const users = randomUUID();

    await manager.insert(Role, [
      { id: admin, name: 'admin' },
      { id: user, name: 'user' },
    ]);
    await manager.insert(Permission, [
      { id: rbac, name: 'rbac' },
      { id: users, name: 'users' },
    ]);

    const manage = randomUUID();
    const ownActions = ['read', 'update', 'delete'].map((name) => ({
      id: randomUUID(),
      permissionId: users,
      name,
    }));

    await manager.insert(PermissionAction, [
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

    await manager.insert(Grant, [
      { id: adminGrant, roleId: admin, permissionId: rbac, allActions: false },
      {
        id: randomUUID(),
        roleId: admin,
        permissionId: users,
        allActions: true,
      },
      { id: userGrant, roleId: user, permissionId: users, allActions: false },
    ]);

    await manager.insert(GrantAction, [
      { grantId: adminGrant, permissionActionId: manage },
      ...ownActions.map((action) => ({
        grantId: userGrant,
        permissionActionId: action.id,
      })),
    ]);

    await manager.insert(UserRole, { userId: adminId, roleId: admin });

    await manager.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT id, $1 FROM users
       WHERE status <> 'pending'
         AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id = users.id)`,
      [user],
    );
  }

  // Runs inside the transaction that activates the account.
  async assignDefaultRole(userId: string) {
    const state = await lockPolicy(this.db.manager);

    // Before bootstrap the first account can register, but has no permissions.
    if (state.version === '0') return;

    const manager = this.db.manager;
    const role = await manager.findOneBy(Role, { name: 'user' });

    if (!role) throw new ApiError(503, 'authorization_unavailable');

    const assignment = { userId, roleId: role.id };

    if (await manager.existsBy(UserRole, assignment)) return;

    await manager.insert(UserRole, assignment);
    await this.bumpVersion(state);
  }

  @Transactional()
  async change<T extends { id: string } | { userId: string } | void>(
    context: PolicyChange,
    write: () => Promise<T>,
  ): Promise<T> {
    const state = await lockPolicy(this.db.manager);

    try {
      const result = await write();

      await requireAdmin(this.db.manager);
      context.policyVersion = await this.bumpVersion(state);

      if (result && 'id' in result) context.rbacEntityId = result.id;

      return result;
    } catch (error) {
      if (error instanceof QueryFailedError && 'code' in error) {
        if (error.code === '23505') throw new ApiError(409, 'already_exists');
        if (error.code === '23503') throw new ApiError(409, 'in_use');
      }

      throw error;
    }
  }

  private async bumpVersion(state: PolicyState) {
    const version = String(BigInt(state.version) + 1n);

    await this.db.manager.update(PolicyState, state.id, { version });

    runOnTransactionCommit(() =>
      this.audit.write({ event: 'rbac_policy_changed', version }),
    );

    return version;
  }
}
