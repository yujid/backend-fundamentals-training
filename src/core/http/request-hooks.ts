import { Injectable, Logger } from '@nestjs/common';
import {
  InjectThrottlerStorage,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ConfigService } from '@/core/config/config.service';
import { ApiError } from './api-error';

declare module 'fastify' {
  interface FastifyContextConfig {
    auth?: 'login' | 'confirm' | 'resend' | 'refresh' | 'logout';
    registration?: 'register' | 'confirm' | 'resend';
  }
}

@Injectable()
export class RequestHooks {
  private readonly logger = new Logger(RequestHooks.name);

  constructor(
    private readonly config: ConfigService,
    @InjectThrottlerStorage() private readonly limits: ThrottlerStorage,
  ) {}

  register(server: FastifyInstance) {
    // Invalid JSON still counts towards the IP limit.
    server.addHook('onRequest', async (request, reply) => {
      this.checkOrigin(request);
      const { auth, registration } = request.routeOptions.config;
      if (auth) {
        reply.header('Cache-Control', 'no-store');
        if (request.protocol !== 'https') {
          this.logger.warn({
            event: 'auth_transport',
            result: 'https_required',
            requestId: request.id,
          });
          throw new ApiError(403, 'https_required');
        }
      }
      if (auth === 'login' || auth === 'refresh')
        await this.limit(request, 'auth_' + auth, 30);
      if (registration === 'register')
        await this.limit(
          request,
          'registration_register',
          this.config.get('REGISTRATION_RATE_LIMIT'),
        );
      if (registration === 'resend')
        await this.limit(request, 'registration_resend', 10);
    });

    server.addHook('onResponse', (request, reply, done) => {
      const { auth, registration } = request.routeOptions.config;
      if (registration)
        this.logger.log({
          event: 'registration_' + registration,
          requestId: request.id,
          statusCode: reply.statusCode,
        });
      if (auth && reply.statusCode === 400 && !request.authAudit) {
        this.logger.log({
          event: 'auth_' + auth,
          result: 'invalid_request',
          requestId: request.id,
        });
      }
      done();
    });
  }

  private checkOrigin(request: FastifyRequest) {
    const { origin } = request.headers;
    const api = this.config.get('PUBLIC_BASE_URL');
    const frontend = this.config.get('CORS_ORIGIN');
    if (origin === api) return;
    const foreignSite = ['same-site', 'cross-site'].includes(
      String(request.headers['sec-fetch-site']),
    );
    const untrusted = origin && origin !== frontend;
    const missingOrigin =
      !origin && ((frontend && frontend !== api) || foreignSite);
    const missingHeader =
      origin && request.headers['x-csrf-protection'] !== '1';
    if (
      untrusted ||
      (request.method === 'POST' && (missingOrigin || missingHeader))
    ) {
      this.logger.warn({
        event: 'auth_csrf',
        result: 'rejected',
        requestId: request.id,
      });
      throw new ApiError(403, 'csrf_rejected');
    }
  }

  private async limit(request: FastifyRequest, operation: string, max: number) {
    // Zero block duration lets the oldest request expire from the sliding window.
    const { isBlocked, timeToBlockExpire } = await this.limits.increment(
      operation + ':' + request.ip,
      60_000,
      max,
      0,
      operation,
    );
    if (isBlocked) {
      this.logger.warn({
        event: operation + '_ip_limit',
        result: 'limited',
        requestId: request.id,
      });
      throw new ApiError(429, 'rate_limit_exceeded', timeToBlockExpire);
    }
  }
}
