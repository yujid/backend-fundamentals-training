import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiOperation,
  ApiAcceptedResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiExcludeEndpoint,
} from '@nestjs/swagger';
import type { FastifyRequest, FastifyReply } from 'fastify';
import { Access } from '@/core/http/access.decorator';
import { ApiErrors } from '@/core/http/api-responses';
import {
  ApiConfirmation,
  ConfirmationRequiredDto,
} from '@/core/http/confirmation.dto';
import { ConfirmationPipe } from '@/core/http/confirmation.pipe';
import { loadConfirmationPage } from '@/core/http/confirmation-page';
import {
  ActiveUserDto,
  RegisterDto,
  RegistrationLinkDto,
  registrationToken,
  ResendRegistrationDto,
  type ConfirmRegistrationDto,
} from './registration.dto';
import { RegistrationService } from './registration.service';

const page = loadConfirmationPage('registration-confirmation.html');

@Controller('auth/register')
export class RegistrationController {
  constructor(private readonly registration: RegistrationService) {}

  @Post()
  @Access({ public: true, registration: 'register' })
  @ApiOperation({ summary: 'Register an account' })
  @ApiCreatedResponse({ type: ActiveUserDto })
  @ApiAcceptedResponse({ type: ConfirmationRequiredDto })
  @ApiErrors(400, 403, 409, 429, 503)
  async register(
    @Body() body: RegisterDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.registration.register(body, request.id);
    reply.code('confirmationRequired' in result ? 202 : 201);
    return result;
  }

  @Post('confirm')
  @Access({ public: true, registration: 'confirm' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm registration by code or link token' })
  @ApiConfirmation(registrationToken)
  @ApiOkResponse({ type: ActiveUserDto })
  @ApiErrors(400, 403, 429, 503)
  confirm(
    @Body(new ConfirmationPipe(RegistrationLinkDto))
    body: ConfirmRegistrationDto,
  ) {
    return this.registration.confirm(body);
  }

  @Post('resend')
  @Access({ public: true, registration: 'resend' })
  @HttpCode(202)
  @ApiOperation({ summary: 'Resend a pending registration confirmation' })
  @ApiAcceptedResponse({ type: ConfirmationRequiredDto })
  @ApiErrors(400, 403, 429, 503)
  resend(@Body() body: ResendRegistrationDto, @Req() request: FastifyRequest) {
    return this.registration.resend(body, request.id);
  }

  @Get('confirm')
  @Access({ public: true })
  @ApiExcludeEndpoint()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', page.csp)
  confirmationPage() {
    return page.html;
  }
}
