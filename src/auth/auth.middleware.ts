import { Injectable, type NestMiddleware } from '@nestjs/common';
import { InjectThrottlerStorage, type ThrottlerStorage } from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../common/api-error.js';
import { AuthAuditService, authContext } from './auth-audit.service.js';
import { confirm, login, refresh } from './auth.api.js';

@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    private readonly audit: AuthAuditService,
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
  ) {}

  async use(request: Request, response: Response, next: NextFunction) {
    const context = authContext(response);
    response.setHeader('Cache-Control', 'no-store');
    if (!request.secure) {
      this.audit.event('auth_transport', 'https_required', context);
      throw new ApiError(403, 'https_required');
    }
    if (request.method !== 'POST') return next();

    response.locals.invalidRequestCode = request.path === confirm.path ? 'invalid_confirmation' : 'invalid_request';
    if (request.path !== login.path && request.path !== refresh.path) return next();

    const operation = request.path === login.path ? 'login' : 'refresh';
    response.once('finish', () => {
      if (response.statusCode === 400) this.audit.event(`auth_${operation}`, 'invalid_request', context);
    });

    // A zero block duration lets the oldest request expire from the sliding window.
    const key = `${operation}:${request.ip}`;
    const { isBlocked, timeToBlockExpire } = await this.storage.increment(key, 60_000, 30, 0, operation);
    if (isBlocked) {
      this.audit.event(`auth_${operation}_ip_limit`, 'limited', context);
      throw new ApiError(429, 'rate_limit_exceeded', timeToBlockExpire);
    }
    next();
  }
}
