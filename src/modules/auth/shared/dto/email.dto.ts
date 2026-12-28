import { EmailAddress } from '@/core/http/decorators/email-address.decorator';

export class EmailDto {
  @EmailAddress()
  email: string;
}
