import { STATUS_CODES } from 'node:http';
import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { QueryFailedError } from 'typeorm';
import { ApiError } from './api-error';

function databaseFailure(error: unknown) {
  if (error instanceof QueryFailedError) return true;
  return (
    error instanceof Error &&
    'code' in error &&
    [
      'ECONNREFUSED',
      'ECONNRESET',
      'ETIMEDOUT',
      '57P01',
      '57P03',
      '53300',
    ].includes(String(error.code))
  );
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const request = http.getRequest<FastifyRequest>();
    const reply = http.getResponse<FastifyReply>();
    if (error instanceof ApiError) {
      const { statusCode, code, retryAfterSeconds, details } = error;
      if (retryAfterSeconds !== undefined)
        reply.header('Retry-After', String(retryAfterSeconds));
      return reply
        .code(statusCode)
        .send({ ...details, code, retryAfterSeconds });
    }
    if (databaseFailure(error)) {
      this.logger.error({
        event: request.authAudit ? 'auth_database' : 'database',
        result: 'unavailable',
        requestId: request.id,
        ...request.authAudit,
      });
      return reply.code(503).send({ code: 'service_unavailable' });
    }

    const status = error instanceof HttpException ? error.getStatus() : 500;
    if (status === 400 || status === 413 || status === 415) {
      const { auth, registration } = request.routeOptions.config;
      const confirm = auth === 'confirm' || registration === 'confirm';
      return reply
        .code(400)
        .send({ code: confirm ? 'invalid_confirmation' : 'invalid_request' });
    }
    if (status < 500)
      return reply.code(status).send({
        code:
          STATUS_CODES[status]?.toLowerCase().replaceAll(' ', '_') ??
          'invalid_request',
      });
    this.logger.error({
      event: 'http_request_error',
      requestId: request.id,
      type: error instanceof Error ? error.name : 'unknown',
    });
    return reply.code(status).send({
      code: status === 503 ? 'service_unavailable' : 'internal_server_error',
    });
  }
}
