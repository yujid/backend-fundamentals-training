import { Injectable, Logger } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AuditService } from '@/core/audit/audit.service';
import { ConfigService } from '@/core/config/config.service';
import { isValidRule, type AccessRule } from '@/core/http/access-rule';
import { ApiError } from '@/core/http/api-error';
import {
  PolicyUnavailable,
  RbacService,
} from '@/modules/rbac/services/rbac.service';
import { AuthenticationService } from '../../authentication/services/authentication.service';
import { authContext } from '../../shared/auth-context';

@Injectable()
export class AuthorizationService {
  private readonly logger = new Logger(AuthorizationService.name);
  private routesValid = true;

  constructor(
    private readonly auth: AuthenticationService,
    private readonly auditLog: AuditService,
    private readonly rbac: RbacService,
    private readonly config: ConfigService,
  ) {}

  checkRoute(operation: string, rule?: AccessRule) {
    if (isValidRule(rule, operation)) return;

    this.routesValid = false;
    this.logger.error({
      event: 'route_configuration',
      operation,
      result: 'invalid',
    });
  }

  async checkReadiness() {
    if (!this.routesValid || !this.auditLog.healthy)
      throw new ApiError(503, 'authorization_unavailable');

    await this.rbac.checkReadiness();
  }

  async authorize(request: FastifyRequest) {
    const rule = request.routeOptions.config.access;

    if (!isValidRule(rule, request.routeOptions.url ?? ''))
      this.unavailable(request, 'route_configuration');

    if (
      rule.type === 'public' ||
      (rule.receipt !== undefined &&
        Object.hasOwn(request.headers, rule.receipt))
    ) {
      this.checkOrigin(request);
      return;
    }

    const { permission, action } = rule;

    if (permission === undefined || action === undefined)
      this.unavailable(request, 'route_configuration');

    try {
      request.userId = await this.auth.authenticate(
        request.cookies.access_token,
        'access',
        authContext(request),
      );
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 401) throw error;

      this.unavailable(request, 'users');
    }

    if (request.protocol !== 'https') throw new ApiError(403, 'https_required');

    this.checkOrigin(request);

    await this.checkPermission(request, request.userId, permission, action);

    if (rule.foreign) {
      const { userId: targetId } = request.params as { userId: string };

      const adminField = request.profileFields?.some(
        (field) => field === 'email' || field === 'status',
      );

      if (targetId !== request.userId || adminField) {
        await this.checkPermission(
          request,
          request.userId,
          permission,
          rule.foreign,
        );
      }

      request.targetUserId = targetId;
    }

    this.audit(request, 'allowed');
  }

  private async checkPermission(
    request: FastifyRequest,
    userId: string,
    permission: string,
    action: string,
  ) {
    request.checkedAction = action;

    const decision = await this.rbac
      .authorize(userId, permission, action)
      .catch((error) => {
        return this.unavailable(
          request,
          error instanceof PolicyUnavailable
            ? error.dependency
            : 'rbac_snapshot',
        );
      });

    // Never combine permissions from two different policy versions.
    if (request.policyVersion && request.policyVersion !== decision.version) {
      this.unavailable(request, 'rbac_version');
    }

    request.policyVersion = decision.version;

    if (!decision.allowed) this.deny(request, 'permission_denied');
  }

  requireOwner(request: FastifyRequest, ownerId: string) {
    if (!request.userId || request.userId !== ownerId)
      this.deny(request, 'ownership_denied');
  }

  private checkOrigin(request: FastifyRequest) {
    const { origin } = request.headers;
    const api = this.config.get('PUBLIC_BASE_URL');
    const frontend = this.config.get('CORS_ORIGIN');

    if (origin === api) return;
    if (origin && origin !== frontend) this.deny(request, 'csrf_rejected');
    if (request.method === 'GET' || request.method === 'HEAD') return;

    const foreignSite = ['same-site', 'cross-site'].includes(
      String(request.headers['sec-fetch-site']),
    );

    if (
      origin
        ? request.headers['x-csrf-protection'] !== '1'
        : foreignSite || (frontend && frontend !== api)
    ) {
      this.deny(request, 'csrf_rejected');
    }
  }

  private deny(request: FastifyRequest, code: string): never {
    this.audit(request, code);
    throw new ApiError(403, code);
  }

  private unavailable(request: FastifyRequest, dependency: string): never {
    this.audit(request, 'authorization_unavailable', dependency);
    throw new ApiError(503, 'authorization_unavailable');
  }

  private audit(request: FastifyRequest, result: string, dependency?: string) {
    const { permission, action } = request.routeOptions.config.access ?? {};

    this.auditLog.write({
      event: 'authorization',
      requestId: request.id,
      actorUserId: request.userId,
      operation: request.method + ' ' + request.routeOptions.url,
      permission,
      action: request.checkedAction ?? action,
      version: request.policyVersion,
      result,
      dependency,
    });
  }
}
