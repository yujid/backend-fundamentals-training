import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import argon2 from 'argon2';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { DatabaseService } from '../database/database.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../common/api-error.js';
import { SMTP_MAILER, type SendMail } from '../mail/smtp.module.js';
import type {
  ActiveUserDto,
  ConfirmationMethod,
  ConfirmationRequiredDto,
  ConfirmRegistrationDto,
  RegisterDto,
  ResendRegistrationDto,
} from './registration.dto.js';
import { createRegistrationMailer, type ConfirmationEmail } from './registration-mail.js';
import { CONFIRMATION_TTL_SECONDS, RESEND_DELAY_SECONDS } from './registration.constants.js';

const MAX_OTP_ATTEMPTS = 5;
const userDetails = { user: { select: { email: true, status: true } } } as const;

type RegistrationChallenge = ConfirmationEmail & { attemptId: string };

@Injectable()
export class RegistrationService {
  private readonly sendConfirmation: ReturnType<typeof createRegistrationMailer>;
  private readonly logger = new Logger(RegistrationService.name);

  constructor(
    private readonly database: DatabaseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SMTP_MAILER) sendMail: SendMail,
  ) {
    this.sendConfirmation = createRegistrationMailer(sendMail, config.publicBaseUrl);
  }

  async register({ email, password }: RegisterDto, requestId: string): Promise<ActiveUserDto | ConfirmationRequiredDto> {
    const db = this.database.client;
    const id = randomUUID();
    const confirmationMethod = this.config.registration.confirmationMethod;
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const challenge = confirmationMethod ? this.issueSecret(confirmationMethod) : null;

    try {
      await db.user.create({
        data: {
          id,
          email,
          passwordHash,
          status: challenge ? 'pending' : 'active',
          registrationChallenge: challenge ? {
            create: {
              id: challenge.attemptId,
              method: challenge.method,
              secretHash: challenge.hash,
              lastSentAt: BigInt(Date.now()),
            },
          } : undefined,
        },
        select: { id: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
        && await db.user.findUnique({ where: { email }, select: { id: true } })) {
        throw new ApiError(409, 'email_already_registered');
      }
      throw error;
    }

    if (!challenge) return { id, email, status: 'active' };
    const { attemptId, method, secret } = challenge;
    return this.emailChallenge({ attemptId, email, method, secret }, requestId);
  }

  async confirm(body: ConfirmRegistrationDto): Promise<ActiveUserDto> {
    const id = 'attemptId' in body ? body.attemptId.toLowerCase() : null;
    const hash = 'token' in body ? this.hashSecret(body.token) : this.hashSecret(body.code, id ?? undefined);
    const user = await this.database.client.$transaction<ActiveUserDto | null>(async transaction => {
      const challenge = await transaction.registrationChallenge.findFirst({
        where: id ? { id, method: 'otp' } : { secretHash: hash, method: 'magic_link' },
        include: userDetails,
      });
      if (!challenge || challenge.user.status !== 'pending') return null;

      if (challenge.attempts === MAX_OTP_ATTEMPTS) {
        throw new ApiError(429, 'otp_attempts_exhausted');
      }
      const now = Date.now();
      if (challenge.consumedAt !== null || now >= Number(challenge.lastSentAt) + CONFIRMATION_TTL_SECONDS * 1000) {
        return null;
      }

      if (challenge.method === 'otp' && !timingSafeEqual(hash, challenge.secretHash)) {
        const attempts = challenge.attempts + 1;
        await transaction.registrationChallenge.update({
          where: { id: challenge.id },
          data: { attempts, consumedAt: attempts === MAX_OTP_ATTEMPTS ? BigInt(now) : null },
        });
        return null;
      }

      await transaction.user.update({ where: { id: challenge.userId }, data: { status: 'active' } });
      await transaction.registrationChallenge.update({ where: { id: challenge.id }, data: { consumedAt: BigInt(now) } });
      return { id: challenge.userId, email: challenge.user.email, status: 'active' };
    });

    if (!user) throw new ApiError(400, 'invalid_confirmation');
    return user;
  }

  async resend({ email }: ResendRegistrationDto, requestId: string): Promise<ConfirmationRequiredDto> {
    const renewed = await this.database.client.$transaction(async transaction => {
      const challenge = await transaction.registrationChallenge.findFirst({
        where: { user: { email } },
        include: userDetails,
      });
      if (!challenge || challenge.user.status !== 'pending') {
        throw new ApiError(400, 'invalid_confirmation');
      }

      const now = Date.now();
      const retryAfter = Math.ceil((Number(challenge.lastSentAt) + RESEND_DELAY_SECONDS * 1000 - now) / 1000);
      if (retryAfter > 0) {
        throw new ApiError(429, 'resend_too_soon', retryAfter);
      }

      const { method, id } = challenge;
      const { secret, hash } = this.issueSecret(method, id, challenge.secretHash);
      await transaction.registrationChallenge.update({
        where: { id },
        data: { secretHash: hash, lastSentAt: BigInt(now), attempts: 0, consumedAt: null },
      });
      return { attemptId: id, email, method, secret };
    });

    return this.emailChallenge(renewed, requestId);
  }

  private hashSecret(secret: string, attemptId?: string) {
    const hmac = createHmac('sha256', this.config.registration.hmacKey);
    if (attemptId) hmac.update(`${attemptId}:`);
    return hmac.update(secret).digest();
  }

  private issueSecret(method: ConfirmationMethod, attemptId: string = randomUUID(), previousHash?: Uint8Array) {
    for (;;) {
      const secret = method === 'otp'
        ? String(randomInt(1_000_000)).padStart(6, '0')
        : randomBytes(32).toString('base64url');
      const hash = this.hashSecret(secret, method === 'otp' ? attemptId : undefined);
      if (!previousHash || !timingSafeEqual(hash, previousHash)) return { attemptId, method, secret, hash };
    }
  }

  private async emailChallenge(challenge: RegistrationChallenge, requestId: string): Promise<ConfirmationRequiredDto> {
    const { method, attemptId } = challenge;
    const audit = { event: 'registration_email', requestId, method, attemptId };
    try {
      await this.sendConfirmation(challenge);
      this.logger.log({ ...audit, result: 'sent' });
    } catch {
      this.logger.warn({ ...audit, result: 'failed' });
      throw new ApiError(503, 'email_delivery_failed');
    }

    return {
      confirmationRequired: true,
      method,
      attemptId,
      expiresInSeconds: CONFIRMATION_TTL_SECONDS,
      resendAfterSeconds: RESEND_DELAY_SECONDS,
    };
  }
}
