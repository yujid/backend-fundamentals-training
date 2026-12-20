import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { HTTPMethods } from 'fastify';
import { ApiError } from './api-error';

export function configureCors(app: NestFastifyApplication, origin: string) {
  const server = app.getHttpAdapter().getInstance();
  const methods: HTTPMethods[] = [
    'GET',
    'HEAD',
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
  ];

  const allowedHeaders = [
    'Content-Type',
    'X-CSRF-Protection',
    'Deletion-Receipt',
  ];
  const names = new Set(allowedHeaders.map((name) => name.toLowerCase()));

  server.addHook('onRequest', (request, _reply, done) => {
    if (request.method !== 'OPTIONS') return done();

    const method = request.headers[
      'access-control-request-method'
    ] as HTTPMethods;
    const headers =
      request.headers['access-control-request-headers']?.split(',') ?? [];

    if (
      request.headers.origin !== origin ||
      !methods.includes(method) ||
      !server.findRoute({ method, url: request.url }) ||
      headers.some((name) => !names.has(name.trim().toLowerCase()))
    ) {
      return done(new ApiError(403, 'csrf_rejected'));
    }

    done();
  });

  app.enableCors({
    origin: [origin],
    methods,
    credentials: true,
    allowedHeaders,
  });
}
