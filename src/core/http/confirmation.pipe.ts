import { ValidationPipe, type Type } from '@nestjs/common';
import { OtpDto } from './confirmation.dto';

export const bodyValidation = {
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
};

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
