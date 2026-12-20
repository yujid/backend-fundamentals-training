import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { AuthorizationService } from './authorization.service';
import { RbacService } from './rbac.service';

@Module({
  imports: [AuthModule],
  providers: [AuthorizationService, RbacService],
  exports: [AuthorizationService],
})
export class AuthorizationModule {}
