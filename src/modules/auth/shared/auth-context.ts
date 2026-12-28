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
