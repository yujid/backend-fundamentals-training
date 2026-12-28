import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';
import type { ChallengeLinkDto } from '@/core/http/dto/challenge-link.dto';
import type { OtpDto } from '../../shared/dto/confirmation.dto';
import { EmailDto } from '../../shared/dto/email.dto';

export class LoginDto extends EmailDto {
  @ApiProperty({ minLength: 1 })
  @IsString()
  @MinLength(1)
  password: string;
}

export type ConfirmLoginDto = OtpDto | ChallengeLinkDto;
