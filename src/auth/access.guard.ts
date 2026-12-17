import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ApiError } from '../common/api-error.js';
import { AuthAuditService, authContext } from './auth-audit.service.js';
import { AuthService } from './auth.service.js';

export type AuthenticatedRequest = Request & { userId: string };

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly audit: AuthAuditService) {}

  async canActivate(execution: ExecutionContext) {
    const http = execution.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const context = authContext(http.getResponse<Response>());
    if (!request.secure) {
      this.audit.event('auth_access', 'https_required', context);
      throw new ApiError(403, 'https_required');
    }
    request.userId = await this.auth.authenticate(request.get('Cookie'), 'access', context);
    return true;
  }
}
