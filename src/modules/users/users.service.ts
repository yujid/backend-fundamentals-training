import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@/core/config/config.service';
import { PhotoStorage } from './photo-storage';
import type { UserProfileDto } from './user-profile.dto';
import { User } from './user.entity';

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
