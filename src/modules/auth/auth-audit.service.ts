import { Injectable, Logger } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

export type AuthAuditContext = {
  requestId: string;
  userId?: string;
  accountRef?: string;
  method?: 'otp' | 'magic_link';
  attemptId?: string;
};

declare module 'fastify' {
  interface FastifyRequest {
    authAudit?: AuthAuditContext;
  }
}

export function authContext(request: FastifyRequest): AuthAuditContext {
  return (request.authAudit ??= { requestId: request.id });
}

@Injectable()
export class AuthAuditService {
  private readonly logger = new Logger(AuthAuditService.name);

  event(event: string, result: string, context: AuthAuditContext) {
    this.logger.log({ event, result, ...context });
  }
}
