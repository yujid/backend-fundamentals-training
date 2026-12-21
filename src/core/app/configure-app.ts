import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from '@fastify/compress';
import fastifyCookie from '@fastify/cookie';
import { ConfigService } from '@/core/config/config.service';
import { HttpExceptionFilter } from '@/core/http/http-exception.filter';
import { RequestHooks } from '@/core/http/request-hooks';
import { bodyValidation } from '@/core/http/confirmation.pipe';

export function createAdapter() {
  const { HTTPS_CERT_PATH, HTTPS_KEY_PATH, TRUST_PROXY } = process.env;
  return new FastifyAdapter({
    trustProxy: TRUST_PROXY || false,
    bodyLimit: 8192,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    https:
      HTTPS_CERT_PATH && HTTPS_KEY_PATH
        ? {
            cert: readFileSync(HTTPS_CERT_PATH),
            key: readFileSync(HTTPS_KEY_PATH),
          }
        : undefined,
  });
}

export async function configureApp(app: NestFastifyApplication) {
  const config = app.get(ConfigService);
  await app.register(compression);
  await app.register(fastifyCookie, { secret: config.get('COOKIE_SECRET') });
  app.useGlobalPipes(new ValidationPipe(bodyValidation));
  app.useGlobalFilters(new HttpExceptionFilter());
  const origin = config.get('CORS_ORIGIN');
  if (origin)
    app.enableCors({
      origin,
      methods: ['GET', 'POST'],
      credentials: true,
      allowedHeaders: ['Content-Type', 'X-CSRF-Protection'],
    });
  app.get(RequestHooks).register(app.getHttpAdapter().getInstance());

  const api = new DocumentBuilder()
    .setTitle('Registration and authentication API')
    .setVersion('1.0')
    .setOpenAPIVersion('3.1.0')
    .addCookieAuth(
      'refresh_token',
      { type: 'apiKey', in: 'cookie' },
      'refresh_token',
    )
    .build();
  SwaggerModule.setup(
    'docs',
    app,
    () => SwaggerModule.createDocument(app, api),
    {
      ui: false,
      raw: ['json'],
      jsonDocumentUrl: '/openapi.json',
    },
  );
}
