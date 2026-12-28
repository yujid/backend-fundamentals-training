import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsUUID,
  Matches,
  ValidateIf,
} from 'class-validator';
import { accessNamePattern } from '@/core/http/access-rule';
import { normalizeActions } from './normalize';
import { RecordResponse } from './record-response';

export class GrantDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  roleId: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  permissionId: string;

  @ApiPropertyOptional({
    type: [String],
    uniqueItems: true,
    maxItems: 64,
    description: 'Omit or pass [] to grant all current and future actions.',
  })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(normalizeActions)
  @IsArray()
  @ArrayMaxSize(64)
  @ArrayUnique()
  @Matches(accessNamePattern, { each: true })
  actions?: string[];
}

export class GrantResponse extends RecordResponse {
  @ApiProperty({ format: 'uuid' }) roleId: string;
  @ApiProperty({ format: 'uuid' }) permissionId: string;
  @ApiProperty() allActions: boolean;
  @ApiProperty({ type: [String] }) actions: string[];
}
