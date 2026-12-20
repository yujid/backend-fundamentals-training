import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { loadConfig } from './config.js';
import { configureApp } from './configure-app.js';

const config = loadConfig();
const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
  bodyParser: false,
  logger: new ConsoleLogger({ json: true }),
  httpsOptions: config.https ? {
    cert: readFileSync(config.https.certPath),
    key: readFileSync(config.https.keyPath),
  } : undefined,
});

app.enableShutdownHooks();
configureApp(app, config);

try {
  await app.listen(config.port, config.host);
} catch (error) {
  await app.close();
  throw error;
}
