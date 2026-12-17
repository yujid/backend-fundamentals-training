import { STATUS_CODES } from 'node:http';
import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, type SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';

function openApiSchema(schema: z.ZodType): SchemaObject {
  const { $schema, ...definition } = z.toJSONSchema(schema);
  return definition as SchemaObject;
}

export function ApiZodOperation(route: {
  summary: string;
  body?: z.ZodType;
  response: Record<number, z.ZodType | undefined>;
  setsCookies?: boolean;
}) {
  return applyDecorators(
    ApiOperation({ summary: route.summary }),
    ...(route.body ? [ApiBody({ schema: openApiSchema(route.body) })] : []),
    ...Object.entries(route.response).map(([code, schema]) => {
      const status = Number(code);
      return ApiResponse({
        status,
        schema: schema && openApiSchema(schema),
        description: STATUS_CODES[status],
        headers: status === 204 && route.setsCookies
          ? { 'Set-Cookie': { description: 'Access and refresh cookies', schema: { type: 'string' } } }
          : undefined,
      });
    }),
  );
}
