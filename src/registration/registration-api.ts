import { STATUS_CODES } from 'node:http';
import { applyDecorators, type PipeTransform } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, type SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiError } from '../lib/http-errors.js';
import {
  activeUserResponse,
  confirmationRequiredResponse,
  confirmBody,
  errorResponse,
  rateLimitResponse,
  registerBody,
  resendBody,
} from './dto.js';

export const register = {
  summary: 'Register an account',
  body: registerBody,
  response: {
    201: activeUserResponse,
    202: confirmationRequiredResponse,
    400: errorResponse,
    409: errorResponse,
    429: rateLimitResponse,
    503: errorResponse,
  },
};

export const confirm = {
  summary: 'Confirm registration by code or link token',
  body: confirmBody,
  response: { 200: activeUserResponse, 400: errorResponse, 429: rateLimitResponse, 503: errorResponse },
};

export const resend = {
  summary: 'Resend a pending registration confirmation',
  body: resendBody,
  response: { 202: confirmationRequiredResponse, 400: errorResponse, 429: rateLimitResponse, 503: errorResponse },
};

export class RegistrationBodyPipe implements PipeTransform {
  constructor(private readonly schema: z.ZodType, private readonly errorCode = 'invalid_request') {}

  transform(body: unknown) {
    const result = this.schema.safeParse(body);
    if (!result.success) throw new ApiError(400, this.errorCode);
    return result.data;
  }
}

function openApiSchema(schema: z.ZodType): SchemaObject {
  const { $schema, ...definition } = z.toJSONSchema(schema);
  return definition as SchemaObject;
}

export function ApiRegistration(route: { summary: string; body: z.ZodType; response: Record<number, z.ZodType> }) {
  return applyDecorators(
    ApiOperation({ summary: route.summary }),
    ApiBody({ schema: openApiSchema(route.body) }),
    ...Object.entries(route.response).map(([code, schema]) => {
      const status = Number(code);
      return ApiResponse({ status, schema: openApiSchema(schema), description: STATUS_CODES[status] });
    }),
  );
}
