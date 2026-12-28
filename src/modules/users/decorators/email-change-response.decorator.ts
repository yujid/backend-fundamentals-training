import { applyDecorators } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiServiceUnavailableResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { errorSchema } from '@/core/http/decorators/api-responses.decorator';
import { EmailChangeResponse } from '../dto/email-change.dto';

export function ApiEmailChangeResponse() {
  return applyDecorators(
    ApiAcceptedResponse({ type: EmailChangeResponse }),
    ApiServiceUnavailableResponse({
      description:
        'If delivery fails, use the returned challengeId to resend after retryAfterSeconds.',
      schema: {
        anyOf: [
          errorSchema,
          {
            allOf: [errorSchema, { $ref: getSchemaPath(EmailChangeResponse) }],
          },
        ],
      },
    }),
  );
}
