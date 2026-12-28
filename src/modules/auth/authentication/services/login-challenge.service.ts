import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { AuditService } from '@/core/audit/audit.service';
import { ConfigService } from '@/core/config/config.service';
import { ApiError } from '@/core/http/api-error';
import { MailService } from '@/core/mail/mail.service';
import { UsersService } from '@/modules/users/services/users.service';
import type { AuthAuditContext } from '../../shared/auth-context';
import {
  LOGIN_RESEND_SECONDS,
  LOGIN_TTL_SECONDS,
  OTP_ATTEMPTS,
} from '../authentication.constants';
import type { ConfirmLoginDto } from '../dto/login.dto';
import { LoginChallenge } from '../entities/login-challenge.entity';
import { SessionTokenService } from './session-token.service';

type Method = LoginChallenge['method'];
type EmailChallenge = {
  attemptId: string;
  email: string;
  method: Method;
  secret: string;
};
const invalidCredentials = () => new ApiError(401, 'invalid_credentials');
const invalidConfirmation = () => new ApiError(400, 'invalid_confirmation');
const exhausted = () => new ApiError(429, 'otp_attempts_exhausted');

@Injectable()
export class LoginChallengeService {
  constructor(
    private readonly users: UsersService,
    @InjectRepository(LoginChallenge)
    private readonly challenges: Repository<LoginChallenge>,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly tokens: SessionTokenService,
    private readonly audit: AuditService,
  ) {}

  private hash(secret: string) {
    return createHmac('sha256', this.config.get('LOGIN_CHALLENGE_HMAC_KEY'))
      .update(secret)
      .digest();
  }

  private generate(method: Method, previous?: Uint8Array) {
    for (;;) {
      const secret =
        method === 'otp'
          ? String(randomInt(1_000_000)).padStart(6, '0')
          : randomBytes(32).toString('base64url');
      const hash = this.hash(secret);
      if (!previous || !timingSafeEqual(hash, previous))
        return { secret, hash };
    }
  }

  private cooldown(lastSentAt: Date, now: number, context: AuthAuditContext) {
    const retryAfter = Math.ceil(
      (lastSentAt.getTime() + LOGIN_RESEND_SECONDS * 1000 - now) / 1000,
    );
    if (retryAfter <= 0) return;
    this.audit.event('auth_challenge_send', 'cooldown', context);
    throw new ApiError(429, 'resend_too_soon', retryAfter);
  }

  async create(userId: string, method: Method, context: AuthAuditContext) {
    const challenge = await this.createAttempt(userId, method, context);
    Object.assign(context, { method, attemptId: challenge.attemptId });
    this.audit.event('auth_challenge_create', 'saved', context);
    await this.deliver(challenge, context, true);
    return { confirmationRequired: true, ...this.response(challenge) };
  }

  @Transactional()
  private async createAttempt(
    userId: string,
    method: Method,
    context: AuthAuditContext,
  ): Promise<EmailChallenge> {
    const user = await this.users.lockAccount(userId);
    if (user?.status !== 'active') throw invalidCredentials();
    const previous = await this.challenges.findOne({
      where: { userId, consumedReason: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });
    const now = Date.now();
    if (previous) {
      this.cooldown(previous.lastSentAt, now, {
        ...context,
        attemptId: previous.id,
        method: previous.method,
      });
      await this.challenges.update(previous.id, { consumedReason: 'replaced' });
    }
    const attemptId = randomUUID();
    const { secret, hash } = this.generate(method, previous?.secretHash);
    await this.challenges.insert({
      id: attemptId,
      userId,
      method,
      secretHash: hash,
      lastSentAt: new Date(now),
    });
    return { attemptId, email: user.email, method, secret };
  }

  // Acquire row locks in the same order as createAttempt.
  private async lockAttempt(id: string, context: AuthAuditContext) {
    context.attemptId = id;
    const reference = await this.challenges.findOne({
      where: { id },
      select: { userId: true },
    });
    if (!reference) throw invalidConfirmation();
    context.userId = reference.userId;
    const user = await this.users.lockAccount(reference.userId);
    const attempt = await this.challenges.findOne({
      where: { id, userId: reference.userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!attempt) throw invalidConfirmation();
    context.method = attempt.method;
    if (attempt.consumedReason === 'attempts_exhausted') throw exhausted();
    if (attempt.consumedReason) throw invalidConfirmation();
    return { user, attempt };
  }

  async confirm(body: ConfirmLoginDto, context: AuthAuditContext) {
    const result = await this.checkAttempt(body, context).catch((error) => {
      this.audit.event(
        'auth_challenge_confirm',
        error instanceof ApiError ? error.code : 'failed',
        context,
      );
      throw error;
    });
    this.audit.event('auth_challenge_confirm', result.outcome, context);
    if (result.error) throw result.error;
    return result.cookies;
  }

  @Transactional()
  private async checkAttempt(body: ConfirmLoginDto, context: AuthAuditContext) {
    const [id, secret] =
      'token' in body ? body.token.split('.') : [body.attemptId, body.code];
    const method = 'token' in body ? 'magic_link' : 'otp';
    const { attempt, user } = await this.lockAttempt(id.toLowerCase(), context);
    // Return failed attempts so the transaction commits the counter and consumption reason.
    const now = Date.now();
    if (now >= attempt.lastSentAt.getTime() + LOGIN_TTL_SECONDS * 1000) {
      return { error: invalidConfirmation(), outcome: 'expired' } as const;
    }
    if (user?.status !== 'active') {
      await this.challenges.update(attempt.id, {
        consumedReason: 'user_inactive',
      });
      return { error: invalidCredentials(), outcome: 'user_inactive' } as const;
    }
    if (attempt.method !== method)
      return { error: invalidConfirmation(), outcome: 'wrong_method' } as const;
    if (!timingSafeEqual(this.hash(secret), attempt.secretHash)) {
      if (method === 'otp') {
        const attempts = attempt.attempts + 1;
        const consumedReason =
          attempts === OTP_ATTEMPTS ? 'attempts_exhausted' : null;
        await this.challenges.update(attempt.id, { attempts, consumedReason });
        if (consumedReason)
          return {
            error: invalidConfirmation(),
            outcome: 'attempts_exhausted',
          } as const;
      }
      return { error: invalidConfirmation(), outcome: 'wrong_secret' } as const;
    }
    const cookies = await this.tokens.issue(user.id, context);
    await this.challenges.update(attempt.id, { consumedReason: 'confirmed' });
    return { cookies, outcome: 'confirmed' } as const;
  }

  async resend(id: string, context: AuthAuditContext) {
    const challenge = await this.renew(id.toLowerCase(), context).catch(
      (error) => {
        this.audit.event(
          'auth_challenge_resend',
          error instanceof ApiError ? error.code : 'failed',
          context,
        );
        throw error;
      },
    );
    if (!challenge) {
      this.audit.event('auth_challenge_resend', 'user_inactive', context);
      throw invalidConfirmation();
    }
    this.audit.event('auth_challenge_resend', 'saved', context);
    await this.deliver(challenge, context);
    return this.response(challenge);
  }

  @Transactional()
  private async renew(
    id: string,
    context: AuthAuditContext,
  ): Promise<EmailChallenge | null> {
    const { attempt, user } = await this.lockAttempt(id, context);
    if (user?.status !== 'active') {
      await this.challenges.update(id, { consumedReason: 'user_inactive' });
      return null;
    }
    const now = Date.now();
    this.cooldown(attempt.lastSentAt, now, context);
    const { secret, hash } = this.generate(attempt.method, attempt.secretHash);
    await this.challenges.update(id, {
      secretHash: hash,
      lastSentAt: new Date(now),
      attempts: 0,
    });
    return { attemptId: id, method: attempt.method, email: user.email, secret };
  }

  private response({ method, attemptId }: EmailChallenge) {
    return {
      method,
      attemptId,
      expiresInSeconds: LOGIN_TTL_SECONDS,
      resendAfterSeconds: LOGIN_RESEND_SECONDS,
    };
  }

  private async deliver(
    challenge: EmailChallenge,
    context: AuthAuditContext,
    firstSend = false,
  ) {
    const { method, attemptId } = challenge;

    try {
      await this.mail.login(challenge);
      this.audit.event('auth_challenge_smtp', 'sent', context);
    } catch {
      this.audit.event('auth_challenge_smtp', 'failed', context);
      const details = firstSend
        ? { confirmationRequired: true, method, attemptId }
        : undefined;
      throw new ApiError(
        503,
        'email_delivery_failed',
        LOGIN_RESEND_SECONDS,
        details,
      );
    }
  }
}
