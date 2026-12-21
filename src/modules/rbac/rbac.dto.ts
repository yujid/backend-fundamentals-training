import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { accessNamePattern } from '@/core/http/access.decorator';

function normalize(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

function normalizeActions({ value }: { value: unknown }) {
  return Array.isArray(value) ? value.map(normalize) : value;
}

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

export class UserRolesDto {
  @ApiProperty({ type: [String], uniqueItems: true })
  @IsArray()
  @IsUUID('all', { each: true })
  @ArrayUnique((id: unknown) =>
    typeof id === 'string' ? id.toLowerCase() : id,
  )
  roleIds: string[];
}

class RecordResponse {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}

export class RoleResponse extends RecordResponse {
  @ApiProperty() name: string;
  @ApiProperty({ type: String, nullable: true }) description: string | null;
}

export class PermissionResponse extends RoleResponse {
  @ApiProperty({ type: [String] }) actions: string[];
}

export class GrantResponse extends RecordResponse {
  @ApiProperty({ format: 'uuid' }) roleId: string;
  @ApiProperty({ format: 'uuid' }) permissionId: string;
  @ApiProperty() allActions: boolean;
  @ApiProperty({ type: [String] }) actions: string[];
}

export class UserRolesResponse extends UserRolesDto {
  @ApiProperty({ format: 'uuid' }) userId: string;
}
