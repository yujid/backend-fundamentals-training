import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import type { HttpErrorContext } from '../lib/http-errors.js';

const events = new Map([
  ['/auth/register', 'registration_register'],
  ['/auth/register/confirm', 'registration_confirm'],
  ['/auth/register/resend', 'registration_resend'],
]);
const logger = new Logger('Registration');

export function auditRegistration(request: Request, response: Response<unknown, HttpErrorContext>, next: NextFunction) {
  if (request.path === '/auth/register/confirm') response.locals.invalidRequestCode = 'invalid_confirmation';

  const event = request.method === 'POST' && events.get(request.path);

  if (event) {
    const requestId = randomUUID();
    response.locals.requestId = requestId;
    response.locals.invalidRequestCode ??= 'invalid_request';
    response.locals.errorEvent = 'registration_request_error';
    response.once('finish', () => logger.log({ event, requestId, statusCode: response.statusCode }));
  }
  next();
}
