import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import argon2 from 'argon2';
import { QueryFailedError, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { ConfigService } from '@/core/config/config.service';
import type { ConfirmationMethod } from '@/core/config/config.types';
import { ApiError } from '@/core/http/api-error';
import { SMTP_MAILER, type SendMail } from '@/core/mail/smtp.module';
import { RbacPolicyService } from '@/modules/rbac/rbac-policy.service';
import { User } from '@/modules/users/user.entity';
import { RegistrationChallenge } from './registration-challenge.entity';
import { confirmationText, type ConfirmationEmail } from './registration-mail';
import type {
  ActiveUserDto,
  ConfirmRegistrationDto,
  RegisterDto,
  ResendRegistrationDto,
} from './registration.dto';
import {
  CONFIRMATION_TTL_SECONDS,
  RESEND_DELAY_SECONDS,
} from './registration.constants';

const MAX_OTP_ATTEMPTS = 5;
type IssuedSecret = {
  attemptId: string;
  method: ConfirmationMethod;
  hash: Buffer;
  secret: string;
};
type RegistrationEmail = ConfirmationEmail & { attemptId: string };

@Injectable()
export class RegistrationService {
  private readonly logger = new Logger(RegistrationService.name);
  private readonly hmacKey: Buffer;

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RegistrationChallenge)
    private readonly challenges: Repository<RegistrationChallenge>,
    private readonly config: ConfigService,
    private readonly policy: RbacPolicyService,
    @Inject(SMTP_MAILER) private readonly sendMail: SendMail,
  ) {
    this.hmacKey = Buffer.from(
      config.get('REGISTRATION_HMAC_KEY'),
      'base64url',
    );
  }

  async register({ email, password }: RegisterDto, requestId: string) {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const id = randomUUID();
    const method = this.config.registrationMethod;
    const challenge = method ? this.issueSecret(method) : null;
    try {
      await this.createAccount(
        { id, email, passwordHash, status: challenge ? 'pending' : 'active' },
        challenge,
      );
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        'constraint' in error &&
        error.constraint === 'users_email_key'
      ) {
        throw new ApiError(409, 'email_already_registered');
      }
      throw error;
    }
    if (!challenge) return { id, email, status: 'active' };
    const { attemptId, secret } = challenge;
    return this.emailChallenge(
      { attemptId, email, method: challenge.method, secret },
      requestId,
    );
  }

  @Transactional()
  private async createAccount(
    user: Pick<User, 'id' | 'email' | 'passwordHash' | 'status'>,
    challenge: IssuedSecret | null,
  ) {
    await this.users.insert(user);

    if (!challenge) return this.policy.assignDefaultRole(user.id);

    await this.challenges.insert({
      id: challenge.attemptId,
      userId: user.id,
      method: challenge.method,
      secretHash: challenge.hash,
      lastSentAt: new Date(),
    });
  }

  async confirm(body: ConfirmRegistrationDto): Promise<ActiveUserDto> {
    const user = await this.activate(body);
    // A wrong OTP must commit its attempt counter before returning an error.
    if (!user) throw new ApiError(400, 'invalid_confirmation');
    return user;
  }

  // Lock the challenge first in both confirmation and resend.
  private lockPendingUser(id: string) {
    return this.users.findOne({
      where: { id, status: 'pending' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  @Transactional()
  private async activate(
    body: ConfirmRegistrationDto,
  ): Promise<ActiveUserDto | null> {
    const id = 'attemptId' in body ? body.attemptId.toLowerCase() : undefined;
    const hash =
      'token' in body
        ? this.hashSecret(body.token)
        : this.hashSecret(body.code, id);
    const challenge = await this.challenges.findOne({
      where: id
        ? { id, method: 'otp' }
        : { secretHash: hash, method: 'magic_link' },
      lock: { mode: 'pessimistic_write' },
    });
    if (!challenge) return null;
    if (challenge.attempts >= MAX_OTP_ATTEMPTS)
      throw new ApiError(429, 'otp_attempts_exhausted');
    const now = new Date();
    if (
      challenge.consumedAt ||
      now.getTime() >=
        challenge.lastSentAt.getTime() + CONFIRMATION_TTL_SECONDS * 1000
    )
      return null;
    const user = await this.lockPendingUser(challenge.userId);
    if (!user) return null;

    if (
      challenge.method === 'otp' &&
      !timingSafeEqual(hash, challenge.secretHash)
    ) {
      const attempts = challenge.attempts + 1;
      await this.challenges.update(challenge.id, {
        attempts,
        consumedAt: attempts === MAX_OTP_ATTEMPTS ? now : null,
      });
      return null;
    }

    await this.users.update(user.id, { status: 'active' });
    await this.policy.assignDefaultRole(user.id);
    await this.challenges.update(challenge.id, { consumedAt: now });

    return { id: user.id, email: user.email, status: 'active' };
  }

  async resend({ email }: ResendRegistrationDto, requestId: string) {
    const renewed = await this.renew(email);
    return this.emailChallenge(renewed, requestId);
  }

  @Transactional()
  private async renew(email: string): Promise<RegistrationEmail> {
    const reference = await this.users.findOneBy({ email, status: 'pending' });
    if (!reference) throw new ApiError(400, 'invalid_confirmation');
    const challenge = await this.challenges.findOne({
      where: { userId: reference.id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!challenge || !(await this.lockPendingUser(reference.id))) {
      throw new ApiError(400, 'invalid_confirmation');
    }
    const now = new Date();
    const retryAfter = Math.ceil(
      (challenge.lastSentAt.getTime() +
        RESEND_DELAY_SECONDS * 1000 -
        now.getTime()) /
        1000,
    );
    if (retryAfter > 0) throw new ApiError(429, 'resend_too_soon', retryAfter);
    const { method, id } = challenge;
    const { secret, hash } = this.issueSecret(method, id, challenge.secretHash);
    await this.challenges.update(id, {
      secretHash: hash,
      lastSentAt: now,
      attempts: 0,
      consumedAt: null,
    });
    return { attemptId: id, method, email, secret };
  }

  private hashSecret(secret: string, attemptId?: string) {
    const hmac = createHmac('sha256', this.hmacKey);
    if (attemptId) hmac.update(`${attemptId}:`);
    return hmac.update(secret).digest();
  }

  private issueSecret(
    method: ConfirmationMethod,
    attemptId: string = randomUUID(),
    previousHash?: Uint8Array,
  ) {
    for (;;) {
      const secret =
        method === 'otp'
          ? String(randomInt(1_000_000)).padStart(6, '0')
          : randomBytes(32).toString('base64url');
      const hash = this.hashSecret(
        secret,
        method === 'otp' ? attemptId : undefined,
      );
      if (!previousHash || !timingSafeEqual(hash, previousHash))
        return { attemptId, method, secret, hash };
    }
  }

  private async emailChallenge(
    challenge: RegistrationEmail,
    requestId: string,
  ) {
    const { method, attemptId } = challenge;
    const audit = { event: 'registration_email', requestId, method, attemptId };
    try {
      await this.sendMail({
        to: challenge.email,
        subject: 'Подтверждение регистрации',
        text: confirmationText(challenge, this.config.get('PUBLIC_BASE_URL')),
      });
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
