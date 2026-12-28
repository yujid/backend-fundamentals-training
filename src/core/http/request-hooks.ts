import { Injectable, Logger } from '@nestjs/common';
import {
  InjectThrottlerStorage,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { isUUID } from 'class-validator';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AuditService } from '@/core/audit/audit.service';
import { ConfigService } from '@/core/config/config.service';
import { AuthorizationService } from '@/modules/auth/authorization/services/authorization.service';
import { userIdPattern, type AccessRule } from './access-rule';
import { ApiError } from './api-error';

function readsProfile(rule?: AccessRule) {
  return (
    rule?.permission === 'users' &&
    rule.action === 'read' &&
    rule.foreign === 'read_any'
  );
}

@Injectable()
export class RequestHooks {
  private readonly logger = new Logger(RequestHooks.name);

  constructor(
    private readonly config: ConfigService,
    private readonly authorization: AuthorizationService,
    private readonly audit: AuditService,
    @InjectThrottlerStorage() private readonly limits: ThrottlerStorage,
  ) {}

  register(server: FastifyInstance) {
    server.addHook('onRoute', ({ method, url, config }) => {
      if (method === 'OPTIONS' && url === '*') return;

      this.authorization.checkRoute(String(method) + ' ' + url, config?.access);
    });

    // Invalid JSON still counts towards the IP limit.
    server.addHook('onRequest', async (request, reply) => {
      if (!request.routeOptions.url) return;

      const { auth, registration, access } = request.routeOptions.config;

      if (access?.foreign) {
        const { userId } = request.params as { userId?: string };

        if (userId !== undefined && !userIdPattern.test(userId))
          throw new ApiError(400, 'invalid_user_id');
      }

      await this.authorization.authorize(request);

      if (readsProfile(access) && request.userId) {
        const self = request.targetUserId === request.userId;

        await this.limit(
          request,
          self ? 'profile_self' : 'profile_foreign',
          self ? 120 : 60,
          request.userId,
        );
      }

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
      const { auth, registration, rbac, access } = request.routeOptions.config;

      if (readsProfile(access)) {
        const { userId } = request.params as { userId: string };
        const actor = request.userId ?? request.authAudit?.userId;

        this.audit.write({
          event: 'profile_read',
          requestId: request.id,
          actorUserId: actor,
          operation: request.method + ' ' + request.routeOptions.url,
          scope: actor ? (actor === userId ? 'self' : 'foreign') : undefined,
          targetUserId: request.targetUserId,
          action: request.checkedAction,
          result: reply.statusCode,
          reason: request.photoError,
          durationMs: reply.elapsedTime,
        });
      }

      if (rbac) {
        const params = request.params as Record<string, string>;
        const id = request.rbacEntityId ?? params[rbac + 'Id'];

        this.audit.write({
          event: 'rbac_admin',
          requestId: request.id,
          actorUserId: request.userId,
          operation: request.method + ' ' + request.routeOptions.url,
          entity: rbac,
          entityId: isUUID(id) ? id : undefined,
          version: request.policyVersion,
          result: reply.statusCode,
        });
      }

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

  private async limit(
    request: FastifyRequest,
    operation: string,
    max: number,
    userId?: string,
  ) {
    // Zero block duration lets the oldest request expire from the sliding window.
    const { isBlocked, timeToBlockExpire } = await this.limits.increment(
      operation + ':' + (userId ?? request.ip),
      60_000,
      max,
      0,
      operation,
    );
    if (isBlocked) {
      this.logger.warn({
        event: operation + (userId ? '_user_limit' : '_ip_limit'),
        result: 'limited',
        requestId: request.id,
      });
      throw new ApiError(429, 'rate_limit_exceeded', timeToBlockExpire);
    }
  }
}
