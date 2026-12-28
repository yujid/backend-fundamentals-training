import { Module } from '@nestjs/common';
import { AuthenticationModule } from './authentication/authentication.module';
import { AuthorizationModule } from './authorization/authorization.module';
import { RegistrationModule } from './registration/registration.module';

@Module({
  imports: [RegistrationModule, AuthenticationModule, AuthorizationModule],
  exports: [AuthorizationModule],
})
export class AuthModule {}
