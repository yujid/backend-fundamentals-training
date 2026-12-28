import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  Matches,
} from 'class-validator';
import { accessNamePattern } from '@/core/http/access-rule';
import { normalizeActions } from './normalize';
import { RoleDto, RoleResponse } from './role.dto';

export class PermissionDto extends RoleDto {
  @ApiProperty({ type: [String], minItems: 1, maxItems: 64, uniqueItems: true })
  @Transform(normalizeActions)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(64)
  @ArrayUnique()
  @Matches(accessNamePattern, { each: true })
  actions: string[];
}

export class PermissionResponse extends RoleResponse {
  @ApiProperty({ type: [String] }) actions: string[];
}
