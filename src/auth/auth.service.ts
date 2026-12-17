import { createHash, createHmac, randomBytes } from 'node:crypto';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import argon2 from 'argon2';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import { ApiError } from '../common/api-error.js';
import { AuthAuditService, type AuthAuditContext } from './auth-audit.service.js';
import { AuthRateLimitService } from './auth-rate-limit.service.js';
import type { LoginDto } from './auth.dto.js';
import { LoginChallengeService } from './login-challenge.service.js';
import { SessionTokenService } from './session-token.service.js';

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly dummyHash = argon2.hash(randomBytes(32), { type: argon2.argon2id });

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly database: DatabaseService,
    private readonly challenges: LoginChallengeService,
    private readonly tokens: SessionTokenService,
    private readonly rateLimits: AuthRateLimitService,
    private readonly audit: AuthAuditService,
  ) {}

  async onModuleInit() {
    await this.dummyHash;
  }

  private async verifyCredentials({ email, password }: LoginDto, context: AuthAuditContext) {
    const user = await this.database.client.user.findUnique({
      where: { email },
      select: { id: true, status: true, passwordHash: true },
    });
    if (user) {
      context.userId = user.id;
      delete context.accountRef;
    }

    try {
      const valid = await argon2.verify(user?.passwordHash ?? await this.dummyHash, password);
      if (valid && user?.status === 'active') return user.id;
    } catch {
      this.audit.event('auth_password_verification', 'failed', context);
      throw new ApiError(503, 'service_unavailable');
    }
  }

  async login(body: LoginDto, ip: string, context: AuthAuditContext) {
    const tag = createHmac('sha256', this.config.authentication.auditKey).update(body.email).digest();
    const accountRef = createHash('sha256').update(tag).digest('base64url');
    context.accountRef = accountRef;
    try {
      const userId = await this.rateLimits.credentials(
        `${accountRef}:${ip}`,
        context,
        () => this.verifyCredentials(body, context),
      );
      if (!userId) throw new ApiError(401, 'invalid_credentials');

      const method = this.config.authentication.confirmationMethod;
      if (method) {
        const response = await this.challenges.create(userId, method, context);
        this.audit.event('auth_login', 'confirmation_required', context);
        return { response };
      }

      const cookies = await this.tokens.issue(userId, context);
      this.audit.event('auth_login', 'success', context);
      return { cookies };
    } catch (error) {
      this.audit.event('auth_login', error instanceof ApiError ? error.code : 'failed', context);
      throw error;
    }
  }

  async authenticate(cookie: string | undefined, use: 'access' | 'refresh', context: AuthAuditContext) {
    const token = await this.tokens.verify(cookie, use);
    if ('reason' in token) {
      this.audit.event(`auth_${use}`, token.reason, context);
      throw new ApiError(401, 'invalid_session');
    }
    context.userId = token.userId;
    const user = await this.database.client.user.findUnique({
      where: { id: token.userId },
      select: { id: true, status: true },
    }).catch(error => {
      this.audit.event(`auth_${use}`, 'failed', context);
      throw error;
    });
    if (user?.status !== 'active') {
      this.audit.event(`auth_${use}`, 'user_inactive', context);
      throw new ApiError(401, 'invalid_session');
    }
    return user.id;
  }

  async refresh(cookie: string | undefined, context: AuthAuditContext) {
    const userId = await this.authenticate(cookie, 'refresh', context);
    const cookies = await this.tokens.issue(userId, context).catch(error => {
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
