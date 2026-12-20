import { Body, Controller, Get, Header, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { ApiZodOperation } from '../common/api-zod-operation.decorator.js';
import { loadConfirmationPage } from '../common/confirmation-page.js';
import { ZodBodyPipe } from '../common/zod-body.pipe.js';
import type { ConfirmRegistrationDto, RegisterDto, ResendRegistrationDto } from './registration.dto.js';
import { confirm, register, resend } from './registration.api.js';
import { RegistrationService } from './registration.service.js';

const page = loadConfirmationPage('registration-confirmation.html');

@Controller()
export class RegistrationController {
  constructor(private readonly registration: RegistrationService) {}

  @Post(register.path)
  @UseGuards(ThrottlerGuard)
  @ApiZodOperation(register)
  async register(
    @Body(new ZodBodyPipe(register.body)) body: RegisterDto,
    @Res({ passthrough: true }) response: Response<unknown, { requestId: string }>,
  ) {
    const result = await this.registration.register(body, response.locals.requestId);
    response.status('confirmationRequired' in result ? 202 : 201);
    return result;
  }

  @Post(confirm.path)
  @HttpCode(200)
  @ApiZodOperation(confirm)
  confirm(@Body(new ZodBodyPipe(confirm.body, 'invalid_confirmation')) body: ConfirmRegistrationDto) {
    return this.registration.confirm(body);
  }

  @Post(resend.path)
  @HttpCode(202)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10 } })
  @ApiZodOperation(resend)
  resend(
    @Body(new ZodBodyPipe(resend.body)) body: ResendRegistrationDto,
    @Res({ passthrough: true }) response: Response<unknown, { requestId: string }>,
  ) {
    return this.registration.resend(body, response.locals.requestId);
  }

  @Get(confirm.path)
  @ApiExcludeEndpoint()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', page.csp)
  confirmationPage() {
    return page.html;
  }
}
