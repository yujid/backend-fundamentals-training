import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from '../config.js';
import { ApiError } from './api-error.js';

export function csrfMiddleware({ publicBaseUrl, corsOrigin }: AppConfig) {
  const logger = new Logger('CSRF');
  const crossOrigin = corsOrigin && corsOrigin !== publicBaseUrl;

  return (request: Request, _response: Response, next: NextFunction) => {
    const origin = request.get('Origin');
    if (origin === publicBaseUrl) return next();

    const post = request.method === 'POST';
    const untrusted = origin && origin !== corsOrigin;
    const foreignSite = ['same-site', 'cross-site'].includes(request.get('Sec-Fetch-Site') ?? '');
    const missingOrigin = !origin && (crossOrigin || foreignSite);
    const missingHeader = origin && request.get('X-CSRF-Protection') !== '1';

    if (untrusted || (post && (missingOrigin || missingHeader))) {
      logger.warn({ event: 'auth_csrf', result: 'rejected', requestId: randomUUID() });
      return next(new ApiError(403, 'csrf_rejected'));
    }
    next();
  };
}
