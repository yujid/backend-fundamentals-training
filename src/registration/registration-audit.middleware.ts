import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { confirm, register, resend } from './registration.api.js';

const events = new Map([
  [register.path, 'registration_register'],
  [confirm.path, 'registration_confirm'],
  [resend.path, 'registration_resend'],
]);
const logger = new Logger('Registration');

export function auditRegistration(request: Request, response: Response, next: NextFunction) {
  if (request.method !== 'POST') return next();

  const event = events.get(request.path);
  const requestId = randomUUID();
  response.locals.requestId = requestId;
  response.locals.invalidRequestCode = request.path === confirm.path ? 'invalid_confirmation' : 'invalid_request';
  response.locals.errorEvent = 'registration_request_error';
  response.once('finish', () => logger.log({ event, requestId, statusCode: response.statusCode }));
  next();
}
