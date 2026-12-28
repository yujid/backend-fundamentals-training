import { Module } from '@nestjs/common';
import { AuditModule } from '@/core/audit/audit.module';
import { UsersModule } from '@/modules/users/users.module';
import { RbacController } from './rbac.controller';
import { RbacAdminService } from './services/rbac-admin.service';
import { RbacPolicyService } from './services/rbac-policy.service';
import { RbacService } from './services/rbac.service';

@Module({
  imports: [AuditModule, UsersModule],
  controllers: [RbacController],
  providers: [RbacService, RbacPolicyService, RbacAdminService],
  exports: [RbacService, RbacPolicyService],
})
export class RbacModule {}
