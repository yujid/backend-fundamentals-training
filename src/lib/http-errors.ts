import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';

export type HttpErrorContext = {
  requestId?: string;
  invalidRequestCode?: string;
  errorEvent?: string;
};

export class ApiError extends Error {
  constructor(readonly statusCode: number, readonly code: string, readonly retryAfterSeconds?: number) {
    super(code);
  }
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response<unknown, HttpErrorContext>>();
    if (error instanceof ApiError) {
      return this.sendError(response, error.statusCode, error.code, error.retryAfterSeconds);
    }
    if (error instanceof ThrottlerException) {
      const namedHeader = response.getHeaderNames().find(name => name.startsWith('retry-after-'));
      const retryAfter = response.getHeader('Retry-After') ?? (namedHeader && response.getHeader(namedHeader));
      if (namedHeader) response.removeHeader(namedHeader);
      return this.sendError(response, 429, 'rate_limit_exceeded', Number(retryAfter) || undefined);
    }

    const status = error instanceof HttpException
      ? error.getStatus()
      : error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
    if (status === 404) return this.sendError(response, 404, 'not_found');
    if (typeof status === 'number' && status >= 400 && status < 500) {
      const code = response.locals.invalidRequestCode;
      return this.sendError(response, code ? 400 : status, code ?? 'invalid_request');
    }

    this.logger.error({ event: response.locals.errorEvent ?? 'http_request_error', requestId: response.locals.requestId });
    return this.sendError(response, 503, 'service_unavailable');
  }

  private sendError(response: Response, status: number, code: string, retryAfterSeconds?: number) {
    if (retryAfterSeconds !== undefined) response.set('Retry-After', String(retryAfterSeconds));
    return response.status(status).json({ code, retryAfterSeconds });
  }
}
