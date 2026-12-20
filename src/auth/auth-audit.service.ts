import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { Response } from 'express';

export type AuthAuditContext = {
  requestId: string;
  userId?: string;
  accountRef?: string;
  method?: 'otp' | 'magic_link';
  attemptId?: string;
};

export function authContext(response: Response): AuthAuditContext {
  response.locals.requestId ??= randomUUID();
  return response.locals.authAudit ??= { requestId: response.locals.requestId };
}

@Injectable()
export class AuthAuditService {
  private readonly logger = new Logger(AuthAuditService.name);

  event(event: string, result: string, context: AuthAuditContext) {
    this.logger.log({ event, result, ...context });
  }
}
