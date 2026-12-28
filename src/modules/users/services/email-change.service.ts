import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  InjectThrottlerStorage,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { AuditService } from '@/core/audit/audit.service';
import { ConfigService } from '@/core/config/config.service';
import { ApiError } from '@/core/http/api-error';
import { ChallengeSecret } from '@/core/mail/challenge-secret';
import { MailService } from '@/core/mail/mail.service';
import type {
  ChangeEmailDto,
  ConfirmEmailDto,
  EmailChallengeDto,
} from '../dto/email-change.dto';
import { isEmailConflict } from '../email-conflict';
import { EmailChangeChallenge } from '../entities/email-change-challenge.entity';
import { User } from '../entities/user.entity';
import { UsersService } from './users.service';

const ttl = 600;
const cooldown = 60;
const invalid = () => new ApiError(400, 'invalid_confirmation');

@Injectable()
export class EmailChangeService {
  private readonly secrets: ChallengeSecret;

  constructor(
    private readonly users: UsersService,
    @InjectRepository(EmailChangeChallenge)
    private readonly challenges: Repository<EmailChangeChallenge>,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    @InjectThrottlerStorage() private readonly limits: ThrottlerStorage,
  ) {
    this.secrets = new ChallengeSecret(config.get('EMAIL_CHANGE_HMAC_KEY'));
  }

  async send(userId: string, body: ChangeEmailDto | EmailChallengeDto) {
    const { challenge, secret } = await this.prepare(userId, body);
    const { id: challengeId, method, newEmail } = challenge;
    const response = {
      confirmationRequired: true,
      method,
      challengeId,
      expiresInSeconds: ttl,
      resendAfterSeconds: cooldown,
    };

    this.log(challenge, 'newEmail' in body ? 'created' : 'resent');

    try {
      await this.mail.emailChange({
        userId,
        challengeId,
        email: newEmail,
        method,
        secret,
      });
    } catch {
      this.log(challenge, 'smtp_unavailable');
      throw new ApiError(503, 'email_delivery_failed', cooldown, response);
    }

    return response;
  }

  @Transactional()
  private async prepare(
    userId: string,
    body: ChangeEmailDto | EmailChallengeDto,
  ) {
    const user = await this.users.lockAccount(userId);
    if (user?.status !== 'active') throw new ApiError(401, 'invalid_session');

    const resend = 'challengeId' in body;
    const previous = await this.challenges.findOne({
      where: resend
        ? { userId, id: body.challengeId }
        : { userId, consumedAt: IsNull() },
      lock: { mode: 'pessimistic_write' },
    });

    let challenge: EmailChangeChallenge;
    if (resend) {
      this.requirePending(previous);
      challenge = previous;
    } else {
      if (
        body.newEmail === user.email ||
        (await this.challenges.manager.existsBy(User, { email: body.newEmail }))
      ) {
        this.audit.write({
          event: 'email_change',
          userId,
          result: 'email_conflict',
        });
        throw new ApiError(409, 'email_already_registered');
      }

      challenge = this.challenges.create({
        id: randomUUID(),
        userId,
        newEmail: body.newEmail,
        method: this.config.get('EMAIL_CHANGE_METHOD'),
      });
    }

    await this.checkLimits(userId, previous);

    if (previous && !resend) await this.consume(previous, 'replaced');

    const { secret, hash } = this.secrets.generate(
      challenge.method,
      previous?.secretHash,
    );
    challenge.secretHash = hash;
    challenge.attempts = 0;
    challenge.lastSentAt = new Date();
    await this.challenges.save(challenge);

    return { challenge, secret };
  }

  private async checkLimits(
    userId: string,
    previous: EmailChangeChallenge | null,
  ) {
    if (previous) {
      const remaining = Math.ceil(
        (previous.lastSentAt.getTime() + cooldown * 1000 - Date.now()) / 1000,
      );
      if (remaining > 0) {
        this.log(previous, 'cooldown');
        throw new ApiError(429, 'resend_too_soon', remaining);
      }
    }

    const limit = await this.limits.increment(
      'email_change:' + userId,
      3_600_000,
      5,
      0,
      'email_change',
    );
    if (limit.isBlocked) {
      this.audit.write({
        event: 'email_change',
        userId,
        result: 'rate_limit_exceeded',
      });
      throw new ApiError(429, 'rate_limit_exceeded');
    }
  }

  async confirm(userId: string, body: ConfirmEmailDto) {
    const result = await this.verify(userId, body);

    this.log(result.challenge, result.outcome);
    if (result.error) throw result.error;

    return result.profile;
  }

  @Transactional()
  private async verify(userId: string, body: ConfirmEmailDto) {
    const [id, secret] =
      'token' in body ? body.token.split('.') : [body.challengeId, body.code];
    const user = await this.users.lockAccount(userId);
    const challenge = await this.challenges.findOne({
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    this.requirePending(challenge);

    const method = 'token' in body ? 'magic_link' : 'otp';
    if (challenge.method !== method) throw invalid();

    // Return failed attempts so the transaction commits the counter and reason.
    if (Date.now() >= challenge.lastSentAt.getTime() + ttl * 1000)
      return { challenge, outcome: 'expired', error: invalid() };

    if (user?.status !== 'active') {
      await this.consume(challenge, 'user_inactive');
      return {
        challenge,
        outcome: 'user_inactive',
        error: new ApiError(401, 'invalid_session'),
      };
    }

    if (!this.secrets.matches(secret, challenge.secretHash)) {
      if (method === 'otp') {
        challenge.attempts++;
        if (challenge.attempts === 5)
          await this.consume(challenge, 'attempts_exhausted');
        else
          await this.challenges.update(challenge.id, {
            attempts: challenge.attempts,
          });
      }

      return {
        challenge,
        outcome: challenge.consumedReason ?? 'wrong_secret',
        error: invalid(),
      };
    }

    try {
      // A nested transaction on the locked connection creates a PostgreSQL savepoint.
      await this.challenges.manager.transaction((manager) =>
        manager.update(User, userId, { email: challenge.newEmail }),
      );
    } catch (error) {
      if (!isEmailConflict(error)) throw error;

      await this.consume(challenge, 'email_conflict');
      return {
        challenge,
        outcome: 'email_conflict',
        error: new ApiError(409, 'email_conflict'),
      };
    }

    await this.consume(challenge, 'confirmed');
    return {
      challenge,
      outcome: 'confirmed',
      profile: await this.users.profile(userId),
    };
  }

  private requirePending(
    challenge: EmailChangeChallenge | null,
  ): asserts challenge is EmailChangeChallenge {
    if (!challenge) throw invalid();

    if (challenge.consumedReason) this.log(challenge, challenge.consumedReason);
    switch (challenge.consumedReason) {
      case null:
        return;
      case 'attempts_exhausted':
        throw new ApiError(429, 'otp_attempts_exhausted');
      case 'admin_override':
      case 'email_conflict':
        throw new ApiError(409, challenge.consumedReason);
      default:
        throw invalid();
    }
  }

  private consume(
    challenge: EmailChangeChallenge,
    reason: NonNullable<EmailChangeChallenge['consumedReason']>,
  ) {
    challenge.consumedReason = reason;
    return this.challenges.update(challenge.id, {
      attempts: challenge.attempts,
      consumedReason: reason,
      consumedAt: new Date(),
    });
  }

  private log(challenge: EmailChangeChallenge, result: string) {
    this.audit.write({
      event: 'email_change',
      userId: challenge.userId,
      challengeId: challenge.id,
      method: challenge.method,
      result,
    });
  }
}
