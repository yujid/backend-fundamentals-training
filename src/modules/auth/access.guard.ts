import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { ApiError } from '@/core/http/api-error';
import { AuthAuditService, authContext } from './auth-audit.service';
import { AuthService } from './auth.service';

export type AuthenticatedRequest = FastifyRequest & { userId: string };

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly audit: AuthAuditService,
  ) {}

  async canActivate(execution: ExecutionContext) {
    const http = execution.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const context = authContext(request);
    if (request.protocol !== 'https') {
      this.audit.event('auth_access', 'https_required', context);
      throw new ApiError(403, 'https_required');
    }
    request.userId = await this.auth.authenticate(
      request.cookies.access_token,
      'access',
      context,
    );
    return true;
  }
}
