import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { RbacAdminService } from './rbac-admin.service';
import { RbacPolicyService } from './rbac-policy.service';
import { RbacController } from './rbac.controller';
import { RbacService } from './rbac.service';

@Module({
  imports: [AuthModule],
  controllers: [RbacController],
  providers: [RbacService, RbacPolicyService, RbacAdminService],
  exports: [RbacService, RbacPolicyService],
})
export class RbacModule {}
