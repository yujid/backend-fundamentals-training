import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { AppConfig } from './config.js';
import { HttpExceptionFilter } from './lib/http-errors.js';
import { auditRegistration } from './registration/registration-audit.js';

export function configureApp(app: NestExpressApplication, config: AppConfig) {
  app.disable('x-powered-by');
  app.set('case sensitive routing', true);
  app.set('strict routing', true);
  if (config.corsOrigin) {
    app.enableCors({ origin: config.corsOrigin, methods: ['GET', 'POST'], allowedHeaders: ['Content-Type'] });
  }
  app.use(auditRegistration);
  app.useBodyParser('json', { limit: 8192 });
  app.useGlobalFilters(new HttpExceptionFilter());

  const openApi = new DocumentBuilder()
    .setTitle('Registration API')
    .setVersion('0.1.0')
    .setOpenAPIVersion('3.1.0')
    .build();
  SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, openApi), {
    ui: false,
    raw: ['json'],
    jsonDocumentUrl: '/openapi.json',
  });
}
