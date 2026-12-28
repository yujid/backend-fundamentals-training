import { ApiProperty } from '@nestjs/swagger';

export class RecordResponse {
  @ApiProperty({ format: 'uuid' }) id: string;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
}
