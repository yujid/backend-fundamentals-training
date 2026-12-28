import { Injectable } from '@nestjs/common';
import { AuditService } from '@/core/audit/audit.service';
import { ApiError } from '@/core/http/api-error';
import type { AuthAuditContext } from '../../shared/auth-context';

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 5;

@Injectable()
export class LoginRateLimitService {
  private readonly failures = new Map<string, number[]>();
  private readonly pending = new Map<string, Promise<void>>();
  private nextSweep = 0;

  constructor(private readonly audit: AuditService) {}

  private recentFailures(pair: string, now: number) {
    const cutoff = now - WINDOW_MS;
    if (now >= this.nextSweep) {
      for (const [key, times] of this.failures) {
        if (times[times.length - 1] <= cutoff) this.failures.delete(key);
      }
      this.nextSweep = now + 60_000;
    }
    return (this.failures.get(pair) ?? []).filter((time) => time > cutoff);
  }

  async credentials(
    pair: string,
    context: AuthAuditContext,
    check: () => Promise<string | undefined>,
  ) {
    // Serialize checks for this email/IP so concurrent logins see the previous failure.
    const previous = this.pending.get(pair) ?? Promise.resolve();
    const result = previous.then(async () => {
      const now = Date.now();
      const times = this.recentFailures(pair, now);
      if (times.length >= MAX_FAILURES) {
        this.audit.event('auth_login_credentials_limit', 'limited', context);
        throw new ApiError(
          429,
          'rate_limit_exceeded',
          Math.ceil((times[0] + WINDOW_MS - now) / 1000),
        );
      }

      const userId = await check();
      if (userId === undefined) this.failures.set(pair, [...times, Date.now()]);
      return userId;
    });

    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.pending.set(pair, tail);
    try {
      return await result;
    } finally {
      if (this.pending.get(pair) === tail) this.pending.delete(pair);
    }
  }
}
