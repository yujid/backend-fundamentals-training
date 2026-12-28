import { ApiBody } from '@nestjs/swagger';

export function ApiConfirmation(token: RegExp, id = 'attemptId') {
  return ApiBody({
    schema: {
      oneOf: [
        {
          type: 'object',
          additionalProperties: false,
          required: [id, 'code'],
          properties: {
            [id]: { type: 'string', format: 'uuid' },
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
