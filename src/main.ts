import { ConsoleLogger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  initializeTransactionalContext,
  StorageDriver,
} from 'typeorm-transactional';
import { AppModule } from './core/app/app.module';
import { configureApp, createAdapter } from './core/app/configure-app';
import { ConfigService } from '@/core/config/config.service';

async function bootstrap() {
  initializeTransactionalContext({ storageDriver: StorageDriver.AUTO });
  await ConfigModule.envVariablesLoaded;
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    createAdapter(),
    { logger: new ConsoleLogger({ json: true }), rawBody: true },
  );
  app.enableShutdownHooks();
  await configureApp(app);
  const config = app.get(ConfigService);
  await app.listen(config.get('PORT'), config.get('HOST'));
}
void bootstrap();
