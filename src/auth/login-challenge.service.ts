import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import type { LoginChallenge, Prisma, User } from '../generated/prisma/client.js';
import { ApiError } from '../common/api-error.js';
import { SMTP_MAILER, type SendMail } from '../mail/smtp.module.js';
import { AuthAuditService, type AuthAuditContext } from './auth-audit.service.js';
import { LOGIN_RESEND_SECONDS, LOGIN_TTL_SECONDS, OTP_ATTEMPTS } from './auth.constants.js';
import { confirm } from './auth.api.js';
import type { ConfirmLoginDto } from './auth.dto.js';
import { SessionTokenService } from './session-token.service.js';

type ChallengeUser = Pick<User, 'id' | 'email' | 'status'>;
type Method = LoginChallenge['method'];
type EmailChallenge = { attemptId: string; email: string; method: Method; secret: string };
const invalidCredentials = () => new ApiError(401, 'invalid_credentials');
const invalidConfirmation = () => new ApiError(400, 'invalid_confirmation');
const exhausted = () => new ApiError(429, 'otp_attempts_exhausted');

@Injectable()
export class LoginChallengeService {
  constructor(
    private readonly database: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SMTP_MAILER) private readonly sendMail: SendMail,
    private readonly tokens: SessionTokenService,
    private readonly audit: AuthAuditService,
  ) {}

  private async lockUser(tx: Prisma.TransactionClient, userId: string) {
    // SQLite acquires its write lock here, before reading or changing the challenge.
    await tx.$executeRaw`UPDATE users SET status = status WHERE id = ${userId}`;
    return tx.user.findUnique({ where: { id: userId }, select: { id: true, email: true, status: true } });
  }

  private hash(secret: string) {
    return createHmac('sha256', this.config.authentication.challengeKey).update(secret).digest();
  }

  private generate(method: Method, previous?: Uint8Array) {
    for (;;) {
      const secret = method === 'otp' ? String(randomInt(1_000_000)).padStart(6, '0') : randomBytes(32).toString('base64url');
      const hash = this.hash(secret);
      if (!previous || !timingSafeEqual(hash, previous)) return { secret, hash };
    }
  }

  private cooldown(lastSentAt: bigint, now: number, context: AuthAuditContext) {
    const retryAfter = Math.ceil((Number(lastSentAt) + LOGIN_RESEND_SECONDS * 1000 - now) / 1000);
    if (retryAfter <= 0) return;
    this.audit.event('auth_challenge_send', 'cooldown', context);
    throw new ApiError(429, 'resend_too_soon', retryAfter);
  }

  async create(userId: string, method: Method, context: AuthAuditContext) {
    const challenge = await this.database.client.$transaction(async tx => {
      const user = await this.lockUser(tx, userId);
      if (user?.status !== 'active') throw invalidCredentials();
      const previous = await tx.loginChallenge.findFirst({
        where: { userId, consumedReason: null },
        select: { id: true, method: true, lastSentAt: true, secretHash: true },
      });
      const now = Date.now();
      if (previous) {
        this.cooldown(previous.lastSentAt, now, { ...context, attemptId: previous.id, method: previous.method });
        await tx.loginChallenge.update({ where: { id: previous.id }, data: { consumedReason: 'replaced' } });
      }
      const attemptId = randomUUID();
      const { secret, hash } = this.generate(method, previous?.secretHash);
      await tx.loginChallenge.create({ data: { id: attemptId, userId, method, secretHash: hash, lastSentAt: BigInt(now) } });
      return { attemptId, email: user.email, method, secret };
    });

    Object.assign(context, { method, attemptId: challenge.attemptId });
    this.audit.event('auth_challenge_create', 'saved', context);
    await this.deliver(challenge, context, true);
    return { confirmationRequired: true, ...this.response(challenge) };
  }

  private async withAttempt<T>(
    id: string,
    context: AuthAuditContext,
    work: (tx: Prisma.TransactionClient, attempt: LoginChallenge, user: ChallengeUser | null) => Promise<T>,
  ) {
    context.attemptId = id;
    const reference = await this.database.client.loginChallenge.findUnique({ where: { id }, select: { userId: true } });
    if (!reference) throw invalidConfirmation();
    context.userId = reference.userId;
    return this.database.client.$transaction(async tx => {
      const user = await this.lockUser(tx, reference.userId);
      const attempt = await tx.loginChallenge.findUnique({ where: { id } });
      if (!attempt) throw invalidConfirmation();
      context.method = attempt.method;
      if (attempt.consumedReason === 'attempts_exhausted') throw exhausted();
      if (attempt.consumedReason) throw invalidConfirmation();
      return work(tx, attempt, user);
    });
  }

  async confirm(body: ConfirmLoginDto, context: AuthAuditContext) {
    const [id, secret] = 'token' in body ? body.token.split('.') : [body.attemptId, body.code];
    const method = 'token' in body ? 'magic_link' : 'otp';
    // Return failed attempts from the transaction so the counter and consumption reason commit.
    const result = await this.withAttempt(id.toLowerCase(), context, async (tx, attempt, user) => {
      const now = Date.now();
      if (now >= Number(attempt.lastSentAt) + LOGIN_TTL_SECONDS * 1000) {
        return { error: invalidConfirmation(), outcome: 'expired' } as const;
      }
      if (user?.status !== 'active') {
        await tx.loginChallenge.update({ where: { id: attempt.id }, data: { consumedReason: 'user_inactive' } });
        return { error: invalidCredentials(), outcome: 'user_inactive' } as const;
      }
      if (attempt.method !== method) return { error: invalidConfirmation(), outcome: 'wrong_method' } as const;
      if (!timingSafeEqual(this.hash(secret), attempt.secretHash)) {
        if (method === 'otp') {
          const attempts = attempt.attempts + 1;
          const consumedReason = attempts === OTP_ATTEMPTS ? 'attempts_exhausted' : null;
          await tx.loginChallenge.update({ where: { id: attempt.id }, data: { attempts, consumedReason } });
          if (consumedReason) return { error: invalidConfirmation(), outcome: 'attempts_exhausted' } as const;
        }
        return { error: invalidConfirmation(), outcome: 'wrong_secret' } as const;
      }
      const cookies = await this.tokens.issue(user.id, context);
      await tx.loginChallenge.update({ where: { id: attempt.id }, data: { consumedReason: 'confirmed' } });
      return { cookies, outcome: 'confirmed' } as const;
    }).catch(error => {
      this.audit.event('auth_challenge_confirm', error instanceof ApiError ? error.code : 'failed', context);
      throw error;
    });
    this.audit.event('auth_challenge_confirm', result.outcome, context);
    if ('error' in result) throw result.error;
    return result.cookies;
  }

  async resend(id: string, context: AuthAuditContext) {
    const challenge = await this.withAttempt(id.toLowerCase(), context, async (tx, attempt, user) => {
      if (user?.status !== 'active') {
        await tx.loginChallenge.update({ where: { id: attempt.id }, data: { consumedReason: 'user_inactive' } });
        return null;
      }
      const now = Date.now();
      this.cooldown(attempt.lastSentAt, now, context);
      const { secret, hash } = this.generate(attempt.method, attempt.secretHash);
      await tx.loginChallenge.update({
        where: { id: attempt.id },
        data: { secretHash: hash, lastSentAt: BigInt(now), attempts: 0 },
      });
      return { attemptId: attempt.id, method: attempt.method, email: user.email, secret };
    }).catch(error => {
      this.audit.event('auth_challenge_resend', error instanceof ApiError ? error.code : 'failed', context);
      throw error;
    });
    if (!challenge) {
      this.audit.event('auth_challenge_resend', 'user_inactive', context);
      throw invalidConfirmation();
    }

    this.audit.event('auth_challenge_resend', 'saved', context);
    await this.deliver(challenge, context);
    return this.response(challenge);
  }

  private response({ method, attemptId }: EmailChallenge) {
    return { method, attemptId, expiresInSeconds: LOGIN_TTL_SECONDS, resendAfterSeconds: LOGIN_RESEND_SECONDS };
  }

  private async deliver(challenge: EmailChallenge, context: AuthAuditContext, firstSend = false) {
    const { method, secret, attemptId, email } = challenge;
    const link = new URL(confirm.path, this.config.publicBaseUrl);
    link.hash = `token=${attemptId}.${secret}`;
    const text = method === 'otp' ? `Код подтверждения входа: ${secret}` : `Откройте ссылку и подтвердите вход:\n${link.href}`;
    try {
      await this.sendMail({ to: email, subject: 'Подтверждение входа', text });
      this.audit.event('auth_challenge_smtp', 'sent', context);
    } catch {
      this.audit.event('auth_challenge_smtp', 'failed', context);
      const details = firstSend ? { confirmationRequired: true, method, attemptId } : undefined;
      throw new ApiError(503, 'email_delivery_failed', LOGIN_RESEND_SECONDS, details);
    }
  }
}
