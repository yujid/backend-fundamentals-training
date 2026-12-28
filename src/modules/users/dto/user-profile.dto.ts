import { ApiProperty } from '@nestjs/swagger';
import { userStatuses, type UserStatus } from '../entities/user.entity';

export class UserProfileDto {
  @ApiProperty() id: string;

  @ApiProperty({ format: 'email' }) email: string;

  @ApiProperty({ type: String, nullable: true, maxLength: 80 }) displayName:
    | string
    | null;

  @ApiProperty({ type: String, format: 'uri', nullable: true }) photoUrl:
    | string
    | null;

  @ApiProperty({ enum: userStatuses }) status: UserStatus;

  @ApiProperty({ format: 'date-time' }) createdAt: string;

  @ApiProperty({ format: 'date-time' }) updatedAt: string;
}
