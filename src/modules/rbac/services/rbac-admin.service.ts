import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { ApiError } from '@/core/http/api-error';
import { UsersService } from '@/modules/users/services/users.service';
import type { GrantDto, GrantResponse } from '../dto/grant.dto';
import type { PermissionDto, PermissionResponse } from '../dto/permission.dto';
import type { RoleDto } from '../dto/role.dto';
import { GrantAction } from '../entities/grant-action.entity';
import { Grant } from '../entities/grant.entity';
import { PermissionAction } from '../entities/permission-action.entity';
import { Permission } from '../entities/permission.entity';
import { Role } from '../entities/role.entity';
import { UserRole } from '../entities/user-role.entity';
import { RbacPolicyService, type PolicyChange } from './rbac-policy.service';

@Injectable()
export class RbacAdminService {
  constructor(
    private readonly db: DataSource,
    private readonly users: UsersService,
    private readonly policy: RbacPolicyService,
  ) {}

  roles() {
    return this.db.manager.find(Role, { order: { name: 'ASC' } });
  }

  saveRole(context: PolicyChange, body: RoleDto, id?: string) {
    return this.policy.change(context, () => this.saveNamed(Role, body, id));
  }

  permissions() {
    return this.db.query<PermissionResponse[]>(`
      SELECT p.id, p.name, p.description, p.created_at AS "createdAt", p.updated_at AS "updatedAt",
             array_agg(a.name ORDER BY a.name) AS actions
      FROM permissions p
      JOIN permission_actions a ON a.permission_id = p.id
      GROUP BY p.id ORDER BY p.name
    `);
  }

  savePermission(context: PolicyChange, body: PermissionDto, id?: string) {
    return this.policy.change(context, async () => {
      const permission = await this.saveNamed(Permission, body, id);
      const permissionId = permission.id;
      const manager = this.db.manager;
      const existing = await manager.findBy(PermissionAction, { permissionId });

      // Keep IDs of unchanged actions. A foreign key protects actions used by a grant.
      const removed = existing.filter((a) => !body.actions.includes(a.name));
      const added = body.actions.filter(
        (name) => !existing.some((a) => a.name === name),
      );

      if (removed.length)
        await manager.delete(
          PermissionAction,
          removed.map((a) => a.id),
        );

      if (added.length) {
        await manager.insert(
          PermissionAction,
          added.map((name) => ({ id: randomUUID(), permissionId, name })),
        );
      }

      return { ...permission, actions: body.actions.toSorted() };
    });
  }

  grants() {
    return this.db.query<GrantResponse[]>(`
      SELECT g.id, g.role_id AS "roleId", g.permission_id AS "permissionId", g.all_actions AS "allActions",
             g.created_at AS "createdAt", g.updated_at AS "updatedAt",
             COALESCE(array_agg(a.name ORDER BY a.name) FILTER (WHERE a.id IS NOT NULL), '{}') AS actions
      FROM grants g
      LEFT JOIN grant_actions ga ON ga.grant_id = g.id
      LEFT JOIN permission_actions a ON a.id = ga.permission_action_id
      GROUP BY g.id ORDER BY g.created_at, g.id
    `);
  }

  saveGrant(context: PolicyChange, body: GrantDto, id?: string) {
    return this.policy.change(context, async () => {
      const manager = this.db.manager;
      const { roleId, permissionId, actions = [] } = body;

      if (id && !(await manager.existsBy(Grant, { id })))
        throw new ApiError(404, 'grant_not_found');

      if (!(await manager.existsBy(Role, { id: roleId })))
        throw new ApiError(404, 'role_not_found');

      if (!(await manager.existsBy(Permission, { id: permissionId })))
        throw new ApiError(404, 'permission_not_found');

      const selected = await manager.findBy(PermissionAction, {
        permissionId,
        name: In(actions),
      });

      if (selected.length !== actions.length)
        throw new ApiError(400, 'invalid_action');

      const grantId = id ?? randomUUID();
      const fields = { roleId, permissionId, allActions: !actions.length };

      if (id) {
        await manager.update(Grant, grantId, fields);
        await manager.delete(GrantAction, { grantId });
      } else {
        await manager.insert(Grant, { id: grantId, ...fields });
      }

      if (selected.length) {
        await manager.insert(
          GrantAction,
          selected.map((action) => ({
            grantId,
            permissionActionId: action.id,
          })),
        );
      }

      const grant = await manager.findOneByOrFail(Grant, { id: grantId });

      return { ...grant, actions: actions.toSorted() };
    });
  }

  remove(
    context: PolicyChange,
    entity: typeof Role | typeof Permission | typeof Grant,
    id: string,
  ) {
    return this.policy.change(context, async () => {
      const result = await this.db.manager.delete(entity, id);

      if (!result.affected) throw new ApiError(404, 'not_found');
    });
  }

  async userRoles(userId: string) {
    await this.requireUser(userId);

    const roles = await this.db.manager.find(UserRole, {
      where: { userId },
      order: { roleId: 'ASC' },
    });

    return { userId, roleIds: roles.map((role) => role.roleId) };
  }

  replaceUserRoles(context: PolicyChange, userId: string, roleIds: string[]) {
    return this.policy.change(context, async () => {
      await this.requireUser(userId);

      const manager = this.db.manager;
      const roles = await manager.findBy(Role, { id: In(roleIds) });

      if (roles.length !== roleIds.length)
        throw new ApiError(404, 'role_not_found');

      await manager.delete(UserRole, { userId });

      if (roles.length)
        await manager.insert(
          UserRole,
          roles.map((role) => ({ userId, roleId: role.id })),
        );

      return { userId, roleIds: roles.map((role) => role.id).sort() };
    });
  }

  private async requireUser(id: string) {
    if (!(await this.users.exists(id)))
      throw new ApiError(404, 'user_not_found');
  }

  private async saveNamed(
    entity: typeof Role | typeof Permission,
    body: RoleDto,
    id?: string,
  ) {
    const manager = this.db.manager;
    const fields = { name: body.name, description: body.description || null };

    if (id) {
      const updated = await manager.update(entity, id, fields);

      if (!updated.affected) throw new ApiError(404, 'not_found');
    } else {
      id = randomUUID();
      await manager.insert(entity, { id, ...fields });
    }

    return manager.findOneByOrFail(entity, { id });
  }
}
