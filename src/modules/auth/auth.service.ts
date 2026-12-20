import { createHash, createHmac, randomBytes } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import argon2 from 'argon2';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@/core/config/config.service';
import { User } from '@/modules/users/user.entity';
import { ApiError } from '@/core/http/api-error';
import { AuthAuditService, type AuthAuditContext } from './auth-audit.service';
import { AuthRateLimitService } from './auth-rate-limit.service';
import type { LoginDto } from './auth.dto';
import { LoginChallengeService } from './login-challenge.service';
import { SessionTokenService } from './session-token.service';

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly dummyHash = argon2.hash(randomBytes(32), {
    type: argon2.argon2id,
  });

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly challenges: LoginChallengeService,
    private readonly tokens: SessionTokenService,
    private readonly rateLimits: AuthRateLimitService,
    private readonly audit: AuthAuditService,
  ) {}

  async onModuleInit() {
    await this.dummyHash;
  }

  private async verifyCredentials(
    { email, password }: LoginDto,
    context: AuthAuditContext,
  ) {
    const user = await this.users.findOne({
      where: { email },
      select: { id: true, status: true, passwordHash: true },
    });
    if (user) {
      context.userId = user.id;
      delete context.accountRef;
    }

    try {
      const valid = await argon2.verify(
        user?.passwordHash ?? (await this.dummyHash),
        password,
      );
      if (valid && user?.status === 'active') return user.id;
    } catch {
      this.audit.event('auth_password_verification', 'failed', context);
      throw new ApiError(503, 'service_unavailable');
    }
  }

  async login(body: LoginDto, ip: string, context: AuthAuditContext) {
    const tag = createHmac('sha256', this.config.get('AUTH_AUDIT_HMAC_KEY'))
      .update(body.email)
      .digest();
    const accountRef = createHash('sha256').update(tag).digest('base64url');
    context.accountRef = accountRef;
    try {
      const userId = await this.rateLimits.credentials(
        `${accountRef}:${ip}`,
        context,
        () => this.verifyCredentials(body, context),
      );
      if (!userId) throw new ApiError(401, 'invalid_credentials');

      const method = this.config.loginMethod;
      if (method) {
        const response = await this.challenges.create(userId, method, context);
        this.audit.event('auth_login', 'confirmation_required', context);
        return { response };
      }

      const cookies = await this.tokens.issue(userId, context);
      this.audit.event('auth_login', 'success', context);
      return { cookies };
    } catch (error) {
      this.audit.event(
        'auth_login',
        error instanceof ApiError ? error.code : 'failed',
        context,
      );
      throw error;
    }
  }

  async authenticate(
    tokenValue: string | undefined,
    use: 'access' | 'refresh',
    context: AuthAuditContext,
  ) {
    const token = await this.tokens.verify(tokenValue, use);
    if ('reason' in token) {
      this.audit.event(`auth_${use}`, token.reason, context);
      throw new ApiError(401, 'invalid_session');
    }
    context.userId = token.userId;
    const user = await this.users
      .findOne({
        where: { id: token.userId },
        select: { id: true, status: true },
      })
      .catch((error) => {
        this.audit.event(`auth_${use}`, 'failed', context);
        throw error;
      });
    if (user?.status !== 'active') {
      this.audit.event(`auth_${use}`, 'user_inactive', context);
      throw new ApiError(401, 'invalid_session');
    }
    return user.id;
  }

  async refresh(tokenValue: string | undefined, context: AuthAuditContext) {
    const userId = await this.authenticate(tokenValue, 'refresh', context);
    const cookies = await this.tokens.issue(userId, context).catch((error) => {
      this.audit.event('auth_refresh', 'service_unavailable', context);
      throw error;
    });
    this.audit.event('auth_refresh', 'success', context);
    return cookies;
  }

  logout(context: AuthAuditContext) {
    this.audit.event('auth_logout', 'success', context);
    return this.tokens.clear();
  }
}
