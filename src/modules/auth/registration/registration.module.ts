import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '@/core/mail/mail.module';
import { RbacModule } from '@/modules/rbac/rbac.module';
import { UsersModule } from '@/modules/users/users.module';
import { RegistrationChallenge } from './entities/registration-challenge.entity';
import { RegistrationController } from './registration.controller';
import { RegistrationService } from './services/registration.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([RegistrationChallenge]),
    MailModule,
    UsersModule,
    RbacModule,
  ],
  controllers: [RegistrationController],
  providers: [RegistrationService],
})
export class RegistrationModule {}
