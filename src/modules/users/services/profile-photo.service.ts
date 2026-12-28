import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { AuditService } from '@/core/audit/audit.service';
import { ApiError } from '@/core/http/api-error';
import { PhotoStorage } from '@/core/storage/photo-storage';
import { User } from '../entities/user.entity';
import { StorageCleanupService } from './storage-cleanup.service';
import { UsersService } from './users.service';

@Injectable()
export class ProfilePhotoService {
  constructor(
    private readonly users: UsersService,
    @InjectRepository(User) private readonly accounts: Repository<User>,
    private readonly photos: PhotoStorage,
    private readonly cleanup: StorageCleanupService,
    private readonly audit: AuditService,
  ) {}

  async upload(id: string, bytes: Buffer) {
    await this.users.editableProfile(id);
    const key = randomBytes(16).toString('hex');

    try {
      await this.photos.write(key, bytes);
    } catch {
      this.audit.write({
        event: 'photo_upload',
        targetUserId: id,
        result: 'storage_unavailable',
      });
      throw new ApiError(503, 'photo_unavailable');
    }

    try {
      return await this.replace(id, key);
    } catch (error) {
      // A lost commit acknowledgement must not cause deletion of a live photo.
      try {
        if (!(await this.accounts.existsBy({ photoKey: key })))
          await this.photos.delete(key);
      } catch {
        this.audit.write({
          event: 'photo_rollback',
          targetUserId: id,
          result: 'cleanup_pending',
        });
      }

      throw error;
    }
  }

  @Transactional()
  private async replace(id: string, key: string) {
    const user = await this.users.editableProfile(id, 'pessimistic_write');

    await this.accounts.update(id, { photoKey: key });
    if (user.photoKey)
      await this.cleanup.enqueue(user.photoKey, 'photo_replaced');

    return this.users.profile(id);
  }

  @Transactional()
  async clear(id: string) {
    const user = await this.users.editableProfile(id, 'pessimistic_write');
    if (!user.photoKey) return;

    await this.accounts.update(id, { photoKey: null });
    await this.cleanup.enqueue(user.photoKey, 'photo_cleared');
  }
}
