import { S3Client } from '@aws-sdk/client-s3';
import { Module } from '@nestjs/common';
import { ConfigService } from '@/core/config/config.service';
import {
  LocalPhotoStorage,
  PhotoStorage,
  S3PhotoStorage,
} from './photo-storage';

@Module({
  providers: [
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
  exports: [PhotoStorage],
})
export class StorageModule {}
