import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Body, Controller, Get, Header, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import { ApiExcludeEndpoint } from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import type { ConfirmRegistrationDto, RegisterDto, ResendRegistrationDto } from './dto.js';
import { ApiRegistration, RegistrationBodyPipe, confirm, register, resend } from './registration-api.js';
import { RegistrationService } from './registration.service.js';

const confirmationPage = readFileSync(new URL('../../assets/registration-confirmation.html', import.meta.url), 'utf8')
  .replaceAll('\r\n', '\n');
const script = confirmationPage.match(/<script>([\s\S]+)<\/script>/)![1];
const scriptHash = createHash('sha256').update(script).digest('base64');

@Controller('auth/register')
export class RegistrationController {
  constructor(private readonly registration: RegistrationService) {}

  @Post()
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ resend: true })
  @ApiRegistration(register)
  async register(
    @Body(new RegistrationBodyPipe(register.body)) body: RegisterDto,
    @Res({ passthrough: true }) response: Response<unknown, { requestId: string }>,
  ) {
    const result = await this.registration.register(body, response.locals.requestId);
    response.status('confirmationRequired' in result ? 202 : 201);
    return result;
  }

  @Post('confirm')
  @HttpCode(200)
  @ApiRegistration(confirm)
  confirm(@Body(new RegistrationBodyPipe(confirm.body, 'invalid_confirmation')) body: ConfirmRegistrationDto) {
    return this.registration.confirm(body);
  }

  @Post('resend')
  @HttpCode(202)
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ default: true })
  @ApiRegistration(resend)
  resend(
    @Body(new RegistrationBodyPipe(resend.body)) body: ResendRegistrationDto,
    @Res({ passthrough: true }) response: Response<unknown, { requestId: string }>,
  ) {
    return this.registration.resend(body, response.locals.requestId);
  }

  @Get('confirm')
  @ApiExcludeEndpoint()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', `default-src 'none'; script-src 'sha256-${scriptHash}'; connect-src 'self'; frame-ancestors 'none'`)
  confirmationPage() {
    return confirmationPage;
  }
}
