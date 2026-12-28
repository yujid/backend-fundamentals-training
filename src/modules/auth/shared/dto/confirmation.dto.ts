import { ApiProperty } from '@nestjs/swagger';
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

export class ChallengeDto {
  @ApiProperty({ enum: ['otp', 'magic_link'] }) method: string;
  @ApiProperty({ format: 'uuid' }) attemptId: string;
  @ApiProperty({ example: 600 }) expiresInSeconds: number;
  @ApiProperty({ example: 60 }) resendAfterSeconds: number;
}

export class ConfirmationRequiredDto extends ChallengeDto {
  @ApiProperty({ enum: [true] }) confirmationRequired: true;
}
