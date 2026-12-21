import { Module } from '@nestjs/common';
import { ConfigModule } from '@/core/config/config.module';
import { DatabaseModule } from '@/core/database/database.module';
import { HealthModule } from '@/core/health/health.module';
import { RequestHooks } from '@/core/http/request-hooks';
import { ThrottlerModule } from '@/core/throttler/throttler.module';
import { AuthorizationModule } from '@/modules/authorization/authorization.module';
import { AuthModule } from '@/modules/auth/auth.module';
import { RegistrationModule } from '@/modules/registration/registration.module';
import { UsersModule } from '@/modules/users/users.module';

@Module({
  providers: [RequestHooks],
  imports: [
    ConfigModule,
    DatabaseModule,
    HealthModule,
    ThrottlerModule,
    UsersModule,
    RegistrationModule,
    AuthModule,
    AuthorizationModule,
  ],
})
export class AppModule {}
