import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SmtpModule } from '@/core/mail/smtp.module';
import { UsersModule } from '@/modules/users/users.module';
import { RegistrationChallenge } from './registration-challenge.entity';
import { RegistrationController } from './registration.controller';
import { RegistrationService } from './registration.service';

@Module({
  imports: [
    UsersModule,
    TypeOrmModule.forFeature([RegistrationChallenge]),
    SmtpModule,
  ],
  controllers: [RegistrationController],
  providers: [RegistrationService],
})
export class RegistrationModule {}
