import { STATUS_CODES } from 'node:http';
import { applyDecorators } from '@nestjs/common';
import { ApiResponse, type SchemaObject } from '@nestjs/swagger';

const errorSchema: SchemaObject = {
  type: 'object',
  required: ['code'],
  properties: {
    code: { type: 'string' },
    retryAfterSeconds: { type: 'integer', minimum: 1 },
  },
};

export function ApiErrors(...statuses: number[]) {
  return applyDecorators(
    ...statuses.map((status) =>
      ApiResponse({
        status,
        description: STATUS_CODES[status],
        schema: errorSchema,
      }),
    ),
  );
}

export function ApiSessionCookies() {
  return ApiResponse({
    status: 204,
    description: 'Sets or clears the session cookies',
    headers: {
      'Set-Cookie': {
        schema: { type: 'string' },
        description: 'access_token and refresh_token',
      },
    },
  });
}

export function ApiLoginUnavailable() {
  return ApiResponse({
    status: 503,
    description: 'Signing, storage or email delivery failed',
    schema: {
      ...errorSchema,
      properties: {
        ...errorSchema.properties,
        confirmationRequired: { type: 'boolean' },
        method: { enum: ['otp', 'magic_link'] },
        attemptId: { type: 'string', format: 'uuid' },
      },
    },
  });
}
