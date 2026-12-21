import { ApiBody, ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

export class AttemptDto {
  @ApiProperty({ format: 'uuid' })
  @Matches(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i)
  attemptId: string;
}

export class OtpDto extends AttemptDto {
  @Matches(/^[0-9]{6}$/)
  code: string;
}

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

export class ChallengeDto {
  @ApiProperty({ enum: ['otp', 'magic_link'] }) method: string;
  @ApiProperty({ format: 'uuid' }) attemptId: string;
  @ApiProperty({ example: 600 }) expiresInSeconds: number;
  @ApiProperty({ example: 60 }) resendAfterSeconds: number;
}

export class ConfirmationRequiredDto extends ChallengeDto {
  @ApiProperty({ enum: [true] }) confirmationRequired: true;
}
