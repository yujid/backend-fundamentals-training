import { Injectable } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { AuditService } from '@/core/audit/audit.service';
import { ApiError } from '@/core/http/api-error';
import { LoginChallenge } from '@/modules/auth/authentication/entities/login-challenge.entity';
import { lockPolicy, requireAdmin } from '@/modules/rbac/management-policy';
import type { UpdateProfileDto } from '../dto/update-profile.dto';
import { isEmailConflict } from '../email-conflict';
import { EmailChangeChallenge } from '../entities/email-change-challenge.entity';
import { User } from '../entities/user.entity';
import { UsersService } from './users.service';

@Injectable()
export class ProfileUpdateService {
  constructor(
    private readonly db: DataSource,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  async update(id: string, body: UpdateProfileDto) {
    try {
      const { profile, statusChanged } = await this.patch(id, body);

      if (statusChanged)
        this.audit.write({
          event: 'profile_status_changed',
          targetUserId: id,
          result: 'success',
        });

      return profile;
    } catch (error) {
      if (!isEmailConflict(error)) throw error;

      this.audit.write({
        event: 'profile_update',
        targetUserId: id,
        result: 'email_conflict',
      });
      throw new ApiError(409, 'email_already_registered');
    }
  }

  @Transactional()
  private async patch(id: string, body: UpdateProfileDto) {
    const manager = this.db.manager;
    if (body.status === 'blocked') await lockPolicy(manager);

    const user = await this.users.editableProfile(id, 'pessimistic_write');
    const changes: UpdateProfileDto = {};

    if (body.displayName !== undefined && body.displayName !== user.displayName)
      changes.displayName = body.displayName;

    if (body.email !== undefined && body.email !== user.email)
      changes.email = body.email;

    if (body.status !== undefined && body.status !== user.status)
      changes.status = body.status;

    const blocking = changes.status === 'blocked';
    if (blocking) await requireAdmin(manager, id);

    if (Object.keys(changes).length) await manager.update(User, id, changes);

    if (changes.email || blocking) {
      await manager.update(
        EmailChangeChallenge,
        { userId: id, consumedAt: IsNull() },
        {
          consumedAt: new Date(),
          consumedReason: changes.email ? 'admin_override' : 'user_inactive',
        },
      );
    }

    if (blocking) {
      await manager.update(
        LoginChallenge,
        { userId: id, consumedReason: IsNull() },
        { consumedReason: 'user_inactive' },
      );
    }

    return {
      profile: await this.users.profile(id),
      statusChanged: changes.status !== undefined,
    };
  }
}
