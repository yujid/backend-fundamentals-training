import { Body, Controller, Get, Header, HttpCode, Ip, Post, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiExcludeEndpoint } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiZodOperation } from '../common/api-zod-operation.decorator.js';
import { loadConfirmationPage } from '../common/confirmation-page.js';
import { ZodBodyPipe } from '../common/zod-body.pipe.js';
import { authContext } from './auth-audit.service.js';
import { confirm, login, logout, refresh, resend } from './auth.api.js';
import type { ConfirmLoginDto, LoginDto, ResendLoginDto } from './auth.dto.js';
import { AuthService } from './auth.service.js';
import { LoginChallengeService } from './login-challenge.service.js';

const page = loadConfirmationPage('login-confirmation.html');

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly challenges: LoginChallengeService,
  ) {}

  @Post(login.path)
  @HttpCode(204)
  @ApiZodOperation(login)
  async login(
    @Body(new ZodBodyPipe(login.body)) body: LoginDto,
    @Ip() ip: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(body, ip, authContext(response));
    if (result.response) {
      response.status(202);
      return result.response;
    }
    response.setHeader('Set-Cookie', result.cookies);
  }

  @Post(confirm.path)
  @HttpCode(204)
  @ApiZodOperation(confirm)
  async confirm(
    @Body(new ZodBodyPipe(confirm.body, 'invalid_confirmation')) body: ConfirmLoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const cookies = await this.challenges.confirm(body, authContext(response));
    response.setHeader('Set-Cookie', cookies);
  }

  @Post(resend.path)
  @HttpCode(202)
  @ApiZodOperation(resend)
  resend(@Body(new ZodBodyPipe(resend.body)) body: ResendLoginDto, @Res({ passthrough: true }) response: Response) {
    return this.challenges.resend(body.attemptId, authContext(response));
  }

  @Post(refresh.path)
  @HttpCode(204)
  @ApiCookieAuth('refresh_token')
  @ApiZodOperation(refresh)
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const cookies = await this.auth.refresh(request.get('Cookie'), authContext(response));
    response.setHeader('Set-Cookie', cookies);
  }

  @Post(logout.path)
  @HttpCode(204)
  @ApiZodOperation(logout)
  logout(@Res({ passthrough: true }) response: Response) {
    response.setHeader('Set-Cookie', this.auth.logout(authContext(response)));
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
