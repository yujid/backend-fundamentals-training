import { ApiResponse } from '@nestjs/swagger';
import { errorSchema } from '@/core/http/decorators/api-responses.decorator';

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
