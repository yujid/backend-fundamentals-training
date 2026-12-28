import { Module } from '@nestjs/common';
import { AuditModule } from '@/core/audit/audit.module';
import { RbacModule } from '@/modules/rbac/rbac.module';
import { AuthenticationModule } from '../authentication/authentication.module';
import { AuthorizationService } from './services/authorization.service';

@Module({
  imports: [AuthenticationModule, AuditModule, RbacModule],
  providers: [AuthorizationService],
  exports: [AuthorizationService],
})
export class AuthorizationModule {}
