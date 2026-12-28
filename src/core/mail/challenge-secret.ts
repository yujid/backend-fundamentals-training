import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import type { ConfirmationMethod } from '@/core/config/config.types';

export class ChallengeSecret {
  constructor(private readonly key: string) {}

  generate(method: ConfirmationMethod, previous?: Buffer) {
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

  matches(secret: string, hash: Buffer) {
    return timingSafeEqual(this.hash(secret), hash);
  }

  private hash(secret: string) {
    return createHmac('sha256', this.key).update(secret).digest();
  }
}
