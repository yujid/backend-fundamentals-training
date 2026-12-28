import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@/core/config/config.service';
import { ApiError } from '@/core/http/api-error';
import { PhotoStorage } from '@/core/storage/photo-storage';
import type { UserProfileDto } from '../dto/user-profile.dto';
import { isEmailConflict } from '../email-conflict';
import { User } from '../entities/user.entity';

export type NewAccount = Pick<User, 'id' | 'email' | 'passwordHash' | 'status'>;

// The API allows opaque user IDs. Only canonical UUIDs can match our database.
const storedId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function hasPhoto(user: User): user is User & { photoKey: string } {
  return (
    !!user.photoKey && user.status !== 'deleting' && user.status !== 'deleted'
  );
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly config: ConfigService,
    private readonly photos: PhotoStorage,
  ) {}

  async createAccount(user: NewAccount) {
    try {
      await this.users.insert(user);
    } catch (error) {
      if (isEmailConflict(error)) {
        throw new ApiError(409, 'email_already_registered');
      }
      throw error;
    }
  }

  async activate(id: string) {
    await this.users.update(id, { status: 'active' });
  }

  exists(id: string) {
    return this.users.existsBy({ id });
  }

  findCredentials(email: string) {
    return this.users.findOne({
      where: { email },
      select: { id: true, status: true, passwordHash: true },
    });
  }

  findStatus(id: string) {
    return this.users.findOne({
      where: { id },
      select: { id: true, status: true },
    });
  }

  findPending(email: string) {
    return this.users.findOne({
      where: { email, status: 'pending' },
      select: { id: true },
    });
  }

  // The caller holds the transaction for the whole confirmation attempt.
  lockAccount(id: string, status?: User['status']) {
    return this.users.findOne({
      where: status ? { id, status } : { id },
      select: { id: true, email: true, status: true },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async editableProfile(id: string, lock?: 'pessimistic_write') {
    if (!storedId.test(id)) throw new NotFoundException();

    const user = await this.users.findOne({
      where: { id },
      select: {
        id: true,
        email: true,
        displayName: true,
        status: true,
        photoKey: true,
      },
      lock: lock ? { mode: lock } : undefined,
    });

    if (!user) throw new NotFoundException();
    if (user.status !== 'active' && user.status !== 'blocked')
      throw new ApiError(409, 'profile_not_editable');

    return user;
  }

  async profile(id: string): Promise<UserProfileDto> {
    if (!storedId.test(id)) throw new NotFoundException();

    const user = await this.users.findOne({
      where: { id },
      select: {
        id: true,
        email: true,
        displayName: true,
        photoKey: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!user) throw new NotFoundException();

    const baseUrl = this.config.get('PUBLIC_API_BASE_URL');

    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      photoUrl: hasPhoto(user) ? `${baseUrl}/users/${user.id}/photo` : null,
      status: user.status,
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  async photo(id: string) {
    if (!storedId.test(id)) throw new NotFoundException();

    const user = await this.users.findOne({
      where: { id },
      select: { id: true, status: true, photoKey: true },
    });

    if (!user || !hasPhoto(user)) throw new NotFoundException();

    return this.photos.read(user.photoKey);
  }
}
