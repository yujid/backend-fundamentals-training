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
import { Access } from '@/core/http/access.decorator';
import {
  ApiErrors,
  ApiLoginUnavailable,
  ApiSessionCookies,
} from '@/core/http/api-responses';
import {
  ApiConfirmation,
  AttemptDto,
  ChallengeDto,
  ConfirmationRequiredDto,
} from '@/core/http/confirmation.dto';
import { ConfirmationPipe } from '@/core/http/confirmation.pipe';
import { loadConfirmationPage } from '@/core/http/confirmation-page';
import { authContext } from './auth-audit.service';
import {
  LoginDto,
  LoginLinkDto,
  loginToken,
  type ConfirmLoginDto,
} from './auth.dto';
import { AuthService } from './auth.service';
import { LoginChallengeService } from './login-challenge.service';

const page = loadConfirmationPage('login-confirmation.html');

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly challenges: LoginChallengeService,
  ) {}

  @Post('login')
  @Access({ public: true, auth: 'login' })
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
  @Access({ public: true, auth: 'confirm' })
  @HttpCode(204)
  @ApiOperation({ summary: 'Confirm sign-in' })
  @ApiConfirmation(loginToken)
  @ApiSessionCookies()
  @ApiErrors(400, 401, 403, 429, 503)
  async confirm(
    @Body(new ConfirmationPipe(LoginLinkDto)) body: ConfirmLoginDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const cookies = await this.challenges.confirm(body, authContext(request));
    reply.header('Set-Cookie', cookies);
  }

  @Post('login/resend')
  @Access({ public: true, auth: 'resend' })
  @HttpCode(202)
  @ApiOperation({ summary: 'Resend a sign-in confirmation' })
  @ApiAcceptedResponse({ type: ChallengeDto })
  @ApiErrors(400, 403, 429, 503)
  resend(@Body() body: AttemptDto, @Req() request: FastifyRequest) {
    return this.challenges.resend(body.attemptId, authContext(request));
  }

  @Post('refresh')
  @Access({ public: true, auth: 'refresh' })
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
  @Access({ public: true, auth: 'logout' })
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
  @Access({ public: true, auth: 'confirm' })
  @ApiExcludeEndpoint()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Content-Security-Policy', page.csp)
  confirmationPage() {
    return page.html;
  }
}
