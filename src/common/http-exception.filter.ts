import { STATUS_CODES } from 'node:http';
import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from './api-error.js';

function isDatabaseFailure(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    // Raw SQL (P2010), transaction API (P2028) and libSQL database errors (P2039).
    return ['P2010', 'P2028', 'P2039'].includes(error.code);
  }
  return error instanceof Prisma.PrismaClientInitializationError
    || error instanceof Prisma.PrismaClientUnknownRequestError;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const { requestId, authAudit, errorEvent } = response.locals;
    if (error instanceof ApiError) {
      return this.sendError(response, error.statusCode, error.code, error.retryAfterSeconds, error.details);
    }
    if (error instanceof ThrottlerException) {
      const retryAfter = Number(response.getHeader('Retry-After')) || undefined;
      return this.sendError(response, 429, 'rate_limit_exceeded', retryAfter);
    }
    if (isDatabaseFailure(error)) {
      this.logger.error({
        event: authAudit ? 'auth_database' : 'database',
        result: 'unavailable',
        requestId,
        ...authAudit,
      });
      return this.sendError(response, 503, 'service_unavailable');
    }

    const status = error instanceof HttpException ? error.getStatus() : undefined;
    if (status === 400) return this.sendError(response, 400, 'invalid_request');
    if (status && status < 500) {
      const code = STATUS_CODES[status]?.toLowerCase().replaceAll(' ', '_') ?? 'invalid_request';
      return this.sendError(response, status, code);
    }

    // Error messages may contain request data or Prisma parameters.
    this.logger.error({
      event: errorEvent ?? 'http_request_error',
      requestId,
      type: error instanceof Error ? error.name : 'unknown',
    });
    return this.sendError(response, status ?? 500, status === 503 ? 'service_unavailable' : 'internal_server_error');
  }

  private sendError(response: Response, status: number, code: string, retryAfterSeconds?: number, details?: Record<string, unknown>) {
    if (retryAfterSeconds !== undefined) response.set('Retry-After', String(retryAfterSeconds));
    return response.status(status).json({ ...details, code, retryAfterSeconds });
  }
}
