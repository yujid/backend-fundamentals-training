import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { appConfig, type AppConfig } from './config.js';
import { configureApp } from './configure-app.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  bodyParser: false,
  logger: new ConsoleLogger({ json: true }),
});
const config = app.get<AppConfig>(appConfig.KEY);

app.enableShutdownHooks();
configureApp(app, config);

try {
  await app.listen(config.port, config.host);
} catch (error) {
  await app.close();
  throw error;
}
