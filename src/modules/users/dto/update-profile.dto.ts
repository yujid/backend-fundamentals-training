import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, Matches, ValidateIf } from 'class-validator';
import { EmailAddress } from '@/core/http/decorators/email-address.decorator';

export class UpdateProfileDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    minLength: 1,
    maxLength: 80,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .replace(/^[\p{White_Space}\uFEFF]+|[\p{White_Space}\uFEFF]+$/gu, '')
          .normalize('NFC')
      : value,
  )
  @Matches(/^[^\p{Cc}]{1,80}$/u)
  displayName?: string | null;

  @ValidateIf((_, value) => value !== undefined)
  @EmailAddress({ required: false })
  email?: string;

  @ApiPropertyOptional({ enum: ['active', 'blocked'] })
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(['active', 'blocked'])
  status?: 'active' | 'blocked';
}
