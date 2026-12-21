import { S3Client } from '@aws-sdk/client-s3';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigService } from '@/core/config/config.service';
import {
  LocalPhotoStorage,
  PhotoStorage,
  S3PhotoStorage,
} from './photo-storage';
import { User } from './user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  controllers: [UsersController],
  providers: [
    UsersService,
    {
      provide: PhotoStorage,
      inject: [ConfigService],
      useFactory(config: ConfigService) {
        const bucket = config.get('PHOTO_S3_BUCKET');

        if (!bucket) return new LocalPhotoStorage('.local-photos');

        return new S3PhotoStorage(
          new S3Client({ forcePathStyle: true }),
          bucket,
        );
      },
    },
  ],
  exports: [TypeOrmModule],
})
export class UsersModule {}
