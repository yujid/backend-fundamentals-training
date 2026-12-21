import { Injectable, Logger } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

export type AuthAuditContext = {
  requestId: string;
  operation?: string;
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
  return (request.authAudit ??= {
    requestId: request.id,
    operation: request.method + ' ' + request.routeOptions.url,
  });
}

@Injectable()
export class AuthAuditService {
  private readonly logger = new Logger(AuthAuditService.name);

  healthy = true;

  event(event: string, result: string, context: AuthAuditContext) {
    this.write({ event, result, ...context });
  }

  write(entry: Record<string, unknown>) {
    try {
      this.logger.log(entry);
      this.healthy = true;
    } catch {
      this.healthy = false;
      console.error(JSON.stringify({ ...entry, auditDelivery: 'failed' }));
    }
  }
}
