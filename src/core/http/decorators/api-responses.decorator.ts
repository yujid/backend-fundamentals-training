import { STATUS_CODES } from 'node:http';
import { applyDecorators } from '@nestjs/common';
import { ApiResponse, type SchemaObject } from '@nestjs/swagger';

export const errorSchema: SchemaObject = {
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
