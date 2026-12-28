import { Module } from '@nestjs/common';
import { AuditModule } from '@/core/audit/audit.module';
import { ConfigModule } from '@/core/config/config.module';
import { DatabaseModule } from '@/core/database/database.module';
import { HealthModule } from '@/core/health/health.module';
import { RequestHooks } from '@/core/http/request-hooks';
import { ThrottlerModule } from '@/core/throttler/throttler.module';
import { AuthModule } from '@/modules/auth/auth.module';
import { RbacModule } from '@/modules/rbac/rbac.module';
import { UsersModule } from '@/modules/users/users.module';

@Module({
  providers: [RequestHooks],
  imports: [
    ConfigModule,
    DatabaseModule,
    HealthModule,
    ThrottlerModule,
    UsersModule,
    AuditModule,
    RbacModule,
    AuthModule,
  ],
})
export class AppModule {}
