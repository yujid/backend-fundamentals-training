import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ApiError } from './api-error.js';

export class ZodBodyPipe implements PipeTransform {
  constructor(private readonly schema: z.ZodType, private readonly errorCode = 'invalid_request') {}

  transform(body: unknown) {
    const result = this.schema.safeParse(body);
    if (!result.success) throw new ApiError(400, this.errorCode);
    return result.data;
  }
}
