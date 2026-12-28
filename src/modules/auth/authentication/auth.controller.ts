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
  ApiAcceptedResponse,
  ApiCookieAuth,
  ApiExcludeEndpoint,
  ApiOperation,
} from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { loadConfirmationPage } from '@/core/http/confirmation-page';
import { Access } from '@/core/http/decorators/access.decorator';
import { ApiConfirmation } from '@/core/http/decorators/api-confirmation.decorator';
import { ApiErrors } from '@/core/http/decorators/api-responses.decorator';
import {
  ChallengeLinkDto,
  challengeToken,
} from '@/core/http/dto/challenge-link.dto';
import { ConfirmationPipe } from '@/core/http/pipes/confirmation.pipe';
import { authContext } from '../shared/auth-context';
import {
  AttemptDto,
  OtpDto,
  ChallengeDto,
  ConfirmationRequiredDto,
} from '../shared/dto/confirmation.dto';
import {
  ApiSessionCookies,
  ApiLoginUnavailable,
} from './decorators/session-responses.decorator';
import { LoginDto, type ConfirmLoginDto } from './dto/login.dto';
import { AuthenticationService } from './services/authentication.service';
import { LoginChallengeService } from './services/login-challenge.service';

const page = loadConfirmationPage(__dirname, 'login-confirmation.html');

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthenticationService,
    private readonly challenges: LoginChallengeService,
  ) {}

  @Post('login')
  @Access({ type: 'public', auth: 'login' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Sign in with email and password' })
  @ApiAcceptedResponse({ type: ConfirmationRequiredDto })
  @ApiSessionCookies()
  @ApiErrors(400, 401, 403, 429)
  @ApiLoginUnavailable()
  async login(
    @Body() body: LoginDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.auth.login(
      body,
      request.ip,
      authContext(request),
    );

    if (result.response) {
      reply.code(202);
      return result.response;
    }

    reply.header('Set-Cookie', result.cookies);
  }

  @Post('login/confirm')
  @Access({ type: 'public', auth: 'confirm' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Confirm sign-in' })
  @ApiConfirmation(challengeToken)
  @ApiSessionCookies()
  @ApiErrors(400, 401, 403, 429, 503)
  async confirm(
    @Body(new ConfirmationPipe(OtpDto, ChallengeLinkDto)) body: ConfirmLoginDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const cookies = await this.challenges.confirm(body, authContext(request));
    reply.header('Set-Cookie', cookies);
  }

  @Post('login/resend')
  @Access({ type: 'public', auth: 'resend' })
  @HttpCode(202)
  @ApiOperation({ summary: 'Resend a sign-in confirmation' })
  @ApiAcceptedResponse({ type: ChallengeDto })
  @ApiErrors(400, 403, 429, 503)
  resend(@Body() body: AttemptDto, @Req() request: FastifyRequest) {
    return this.challenges.resend(body.attemptId, authContext(request));
  }

  @Post('refresh')
  @Access({ type: 'public', auth: 'refresh' })
  @HttpCode(204)
  @ApiCookieAuth('refresh_token')
  @ApiOperation({ summary: 'Refresh session cookies' })
  @ApiSessionCookies()
  @ApiErrors(401, 403, 429, 503)
  async refresh(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const cookies = await this.auth.refresh(
      request.cookies.refresh_token,
      authContext(request),
    );
    reply.header('Set-Cookie', cookies);
  }

  @Post('logout')
  @Access({ type: 'public', auth: 'logout' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Clear session cookies' })
  @ApiSessionCookies()
  @ApiErrors(403)
  logout(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    reply.header('Set-Cookie', this.auth.logout(authContext(request)));
  }

  @Get('login/confirm')
  @Access({ type: 'public', auth: 'confirm' })
  @ApiExcludeEndpoint()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', page.csp)
  confirmationPage() {
    return page.html;
  }
}
