import { ApiBody } from '@nestjs/swagger';

export function ApiConfirmation(token: RegExp) {
  return ApiBody({
    schema: {
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: ['attemptId', 'code'],
          properties: {
            attemptId: { type: 'string', format: 'uuid' },
            code: { type: 'string', pattern: '^[0-9]{6}$' },
          },
        },
        {
          type: 'object',
          additionalProperties: false,
          required: ['token'],
          properties: { token: { type: 'string', pattern: token.source } },
        },
      ],
    },
  });
}
