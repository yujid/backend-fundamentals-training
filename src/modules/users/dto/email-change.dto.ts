import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, Matches } from 'class-validator';
import { EmailAddress } from '@/core/http/decorators/email-address.decorator';
import type { ChallengeLinkDto } from '@/core/http/dto/challenge-link.dto';

export class ChangeEmailDto {
  @EmailAddress()
  newEmail: string;
}

export class EmailChallengeDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  challengeId: string;
}

export class EmailCodeDto extends EmailChallengeDto {
  @Matches(/^[0-9]{6}$/)
  code: string;
}

export type ConfirmEmailDto = EmailCodeDto | ChallengeLinkDto;

export class EmailChangeResponse extends EmailChallengeDto {
  @ApiProperty({ enum: [true] }) confirmationRequired: true;
  @ApiProperty({ enum: ['otp', 'magic_link'] }) method: string;
  @ApiProperty({ example: 600 }) expiresInSeconds: number;
  @ApiProperty({ example: 60 }) resendAfterSeconds: number;
}
