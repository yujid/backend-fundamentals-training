import { ValidationPipe, type Type } from '@nestjs/common';
import { bodyValidation } from '@/core/http/body-validation';
import { OtpDto } from '../dto/confirmation.dto';

// Select a single DTO so an OTP and a link token cannot be mixed in one request.
export class ConfirmationPipe extends ValidationPipe {
  constructor(private readonly linkDto: Type<{ token: string }>) {
    super(bodyValidation);
  }

  transform(value: unknown) {
    const link = value && typeof value === 'object' && 'token' in value;
    return super.transform(value, {
      type: 'body',
      metatype: link ? this.linkDto : OtpDto,
    });
  }
}
