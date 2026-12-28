import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, Length } from 'class-validator';
import type { OtpDto } from '../../shared/dto/confirmation.dto';
import { EmailDto } from '../../shared/dto/email.dto';

export class RegisterDto extends EmailDto {
  @ApiProperty({
    minLength: 8,
    maxLength: 128,
    description: 'At least one letter and one digit. Whitespace is preserved.',
  })
  @IsString()
  @Length(8, 128)
  @Matches(/(?=[\s\S]*\p{L})(?=[\s\S]*\p{Nd})/u)
  password: string;
}

export const registrationToken = /^[A-Za-z0-9_-]{43}$/;
export class RegistrationLinkDto {
  @Matches(registrationToken)
  token: string;
}
export type ConfirmRegistrationDto = OtpDto | RegistrationLinkDto;
export class ResendRegistrationDto extends EmailDto {}
export class ActiveUserDto extends EmailDto {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty({ enum: ['active'] }) status: 'active';
}
