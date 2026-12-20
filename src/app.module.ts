import { Module, type DynamicModule } from '@nestjs/common';
import { ConfigModule, registerAs } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module.js';
import type { AppConfig } from './config.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health.controller.js';
import { RegistrationModule } from './registration/registration.module.js';

@Module({
  imports: [DatabaseModule, RegistrationModule, AuthModule],
  controllers: [HealthController],
})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [registerAs('app', () => config)] }),
        ThrottlerModule.forRoot([{ limit: config.registration.rateLimit, ttl: 60_000 }]),
      ],
    };
  }
}
