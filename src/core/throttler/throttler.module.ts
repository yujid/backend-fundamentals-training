import { Module } from '@nestjs/common';
import { ThrottlerModule as NestThrottlerModule } from '@nestjs/throttler';

import { ConfigModule } from '@/core/config/config.module';
import { ConfigService } from '@/core/config/config.service';

@Module({
  imports: [
    NestThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.get('THROTTLE_GLOBAL_TTL'),
          limit: config.get('THROTTLE_GLOBAL_LIMIT'),
        },
      ],
    }),
  ],
  exports: [NestThrottlerModule],
})
export class ThrottlerModule {}
