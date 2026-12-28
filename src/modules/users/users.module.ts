import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '@/core/audit/audit.module';
import { MailModule } from '@/core/mail/mail.module';
import { StorageModule } from '@/core/storage/storage.module';
import { EmailChangeController } from './email-change.controller';
import { EmailChangeChallenge } from './entities/email-change-challenge.entity';
import { StorageCleanupJob } from './entities/storage-cleanup-job.entity';
import { User } from './entities/user.entity';
import { EmailChangeService } from './services/email-change.service';
import { ProfilePhotoService } from './services/profile-photo.service';
import { ProfileUpdateService } from './services/profile-update.service';
import { StorageCleanupService } from './services/storage-cleanup.service';
import { UsersService } from './services/users.service';
import { UsersController } from './users.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, EmailChangeChallenge, StorageCleanupJob]),
    AuditModule,
    MailModule,
    StorageModule,
  ],
  controllers: [UsersController, EmailChangeController],
  providers: [
    UsersService,
    EmailChangeService,
    ProfilePhotoService,
    ProfileUpdateService,
    StorageCleanupService,
  ],
  exports: [UsersService],
})
export class UsersModule {}
