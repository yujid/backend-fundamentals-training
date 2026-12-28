import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { accessNamePattern } from '@/core/http/access-rule';
import { normalize } from './normalize';
import { RecordResponse } from './record-response';

export class RoleDto {
  @ApiProperty({ pattern: accessNamePattern.source })
  @Transform(({ value }: { value: unknown }) => normalize(value))
  @Matches(accessNamePattern)
  name: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class RoleResponse extends RecordResponse {
  @ApiProperty() name: string;
  @ApiProperty({ type: String, nullable: true }) description: string | null;
}
