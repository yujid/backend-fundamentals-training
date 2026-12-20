import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { csrfMiddleware } from './common/csrf.middleware.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import type { AppConfig } from './config.js';

export function configureApp(app: NestExpressApplication, config: AppConfig) {
  app.disable('x-powered-by');
  app.set('case sensitive routing', true);
  app.set('strict routing', true);
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);
  if (config.corsOrigin) {
    app.enableCors({
      origin: config.corsOrigin,
      credentials: true,
      methods: ['GET', 'POST'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Protection'],
    });
  }
  app.use(csrfMiddleware(config));
  app.useGlobalFilters(new HttpExceptionFilter());

  const openApi = new DocumentBuilder()
    .setTitle('Authentication API')
    .setVersion('0.1.0')
    .setOpenAPIVersion('3.1.0')
    .addCookieAuth('refresh_token', { type: 'apiKey', in: 'cookie' }, 'refresh_token')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, openApi), {
    ui: false,
    raw: ['json'],
    jsonDocumentUrl: '/openapi.json',
  });
}
