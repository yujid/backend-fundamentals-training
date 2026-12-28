import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MinLength } from 'class-validator';
import type { OtpDto } from '../../shared/dto/confirmation.dto';
import { EmailDto } from '../../shared/dto/email.dto';

export class LoginDto extends EmailDto {
  @ApiProperty({ minLength: 1 })
  @IsString()
  @MinLength(1)
  password: string;
}

// A canonical 32-byte base64url secret ends with two zero padding bits.
export const loginToken =
  /^[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}\.[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
export class LoginLinkDto {
  @Matches(loginToken)
  token: string;
}
export type ConfirmLoginDto = OtpDto | LoginLinkDto;
