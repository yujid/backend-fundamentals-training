import { ApiProperty } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsUUID } from 'class-validator';

export class UserRolesDto {
  @ApiProperty({ type: [String], uniqueItems: true })
  @IsArray()
  @IsUUID('all', { each: true })
  @ArrayUnique((id: unknown) =>
    typeof id === 'string' ? id.toLowerCase() : id,
  )
  roleIds: string[];
}

export class UserRolesResponse extends UserRolesDto {
  @ApiProperty({ format: 'uuid' }) userId: string;
}
