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
import { loadConfirmationPage } from '@/core/http/confirmation-page';
import { Access } from '@/core/http/decorators/access.decorator';
import { ApiConfirmation } from '@/core/http/decorators/api-confirmation.decorator';
import { ApiErrors } from '@/core/http/decorators/api-responses.decorator';
import { ConfirmationPipe } from '@/core/http/pipes/confirmation.pipe';
import {
  ConfirmationRequiredDto,
  OtpDto,
} from '../shared/dto/confirmation.dto';
import {
  ActiveUserDto,
  RegisterDto,
  RegistrationLinkDto,
  registrationToken,
  ResendRegistrationDto,
  type ConfirmRegistrationDto,
} from './dto/registration.dto';
import { RegistrationService } from './services/registration.service';

const page = loadConfirmationPage(__dirname, 'registration-confirmation.html');

@Controller('auth/register')
export class RegistrationController {
  constructor(private readonly registration: RegistrationService) {}

  @Post()
  @Access({ type: 'public', registration: 'register' })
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
  @Access({ type: 'public', registration: 'confirm' })
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm registration by code or link token' })
  @ApiConfirmation(registrationToken)
  @ApiOkResponse({ type: ActiveUserDto })
  @ApiErrors(400, 403, 429, 503)
  confirm(
    @Body(new ConfirmationPipe(OtpDto, RegistrationLinkDto))
    body: ConfirmRegistrationDto,
  ) {
    return this.registration.confirm(body);
  }

  @Post('resend')
  @Access({ type: 'public', registration: 'resend' })
  @HttpCode(202)
  @ApiOperation({ summary: 'Resend a pending registration confirmation' })
  @ApiAcceptedResponse({ type: ConfirmationRequiredDto })
  @ApiErrors(400, 403, 429, 503)
  resend(@Body() body: ResendRegistrationDto, @Req() request: FastifyRequest) {
    return this.registration.resend(body, request.id);
  }

  @Get('confirm')
  @Access({ type: 'public' })
  @ApiExcludeEndpoint()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', page.csp)
  confirmationPage() {
    return page.html;
  }
}
