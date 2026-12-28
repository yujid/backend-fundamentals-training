import fastifyCookie from '@fastify/cookie';
import { Injectable } from '@nestjs/common';
import { errors, jwtVerify, SignJWT } from 'jose';
import { getDomain } from 'tldts';
import { AuditService } from '@/core/audit/audit.service';
import { ConfigService } from '@/core/config/config.service';
import { ApiError } from '@/core/http/api-error';
import type { AuthAuditContext } from '../../shared/auth-context';
import { JWT_TTL } from '../authentication.constants';

type TokenUse = keyof typeof JWT_TTL;
type VerificationFailure =
  | 'missing'
  | 'malformed'
  | 'signature'
  | 'expired'
  | 'claims'
  | 'token_use';
const cookieNames = {
  access: 'access_token',
  refresh: 'refresh_token',
} as const;
const cookiePaths = { access: '/', refresh: '/auth/refresh' } as const;
const clockTolerance = 30;

function site(value: string) {
  const { protocol, hostname } = new URL(value);
  return `${protocol}//${getDomain(hostname, { allowPrivateDomains: true }) ?? hostname}`;
}

@Injectable()
export class SessionTokenService {
  private readonly sameSite: 'strict' | 'none';
  private readonly issuer: string;
  private readonly audience: string;
  private readonly keys: Record<TokenUse, Buffer>;

  constructor(
    config: ConfigService,
    private readonly audit: AuditService,
  ) {
    this.issuer = config.get('JWT_ISSUER');
    this.audience = config.get('JWT_AUDIENCE');
    this.keys = {
      access: Buffer.from(config.get('JWT_ACCESS_SECRET')),
      refresh: Buffer.from(config.get('JWT_REFRESH_SECRET')),
    };
    const origin = config.get('CORS_ORIGIN');
    this.sameSite =
      origin && site(origin) !== site(config.get('PUBLIC_BASE_URL'))
        ? 'none'
        : 'strict';
  }

  async issue(userId: string, context: AuthAuditContext) {
    const now = Math.floor(Date.now() / 1000);
    const sign = (use: TokenUse) =>
      new SignJWT({ token_use: use })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(userId)
        .setIssuer(this.issuer)
        .setAudience(this.audience)
        .setIssuedAt(now)
        .setExpirationTime(now + JWT_TTL[use])
        .sign(this.keys[use]);

    try {
      const [access, refresh] = await Promise.all([
        sign('access'),
        sign('refresh'),
      ]);
      return [
        this.cookie('access', access, now),
        this.cookie('refresh', refresh, now),
      ];
    } catch {
      this.audit.event('auth_token_signing', 'failed', context);
      throw new ApiError(503, 'service_unavailable');
    }
  }

  clear() {
    return [this.cookie('access', '', 0), this.cookie('refresh', '', 0)];
  }

  private cookie(use: TokenUse, token: string, issuedAt: number) {
    return fastifyCookie.serialize(cookieNames[use], token, {
      httpOnly: true,
      secure: true,
      sameSite: this.sameSite,
      path: cookiePaths[use],
      maxAge: token ? JWT_TTL[use] : 0,
      expires: new Date(token ? (issuedAt + JWT_TTL[use]) * 1000 : 0),
    });
  }

  async verify(
    token: string | undefined,
    use: TokenUse,
  ): Promise<{ userId: string } | { reason: VerificationFailure }> {
    if (!token) return { reason: 'missing' };

    try {
      const { payload } = await jwtVerify(token, this.keys[use], {
        algorithms: ['HS256'],
        issuer: this.issuer,
        audience: this.audience,
        requiredClaims: ['sub', 'iat', 'exp', 'token_use'],
        clockTolerance,
      });
      if (payload.token_use !== use) return { reason: 'token_use' };
      if (
        typeof payload.sub !== 'string' ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(payload.sub) ||
        payload.aud !== this.audience ||
        typeof payload.iat !== 'number' ||
        !Number.isSafeInteger(payload.iat) ||
        typeof payload.exp !== 'number' ||
        !Number.isSafeInteger(payload.exp) ||
        payload.exp <= payload.iat ||
        payload.iat > Math.floor(Date.now() / 1000) + clockTolerance
      )
        return { reason: 'claims' };
      return { userId: payload.sub };
    } catch (error) {
      if (error instanceof errors.JWTExpired) return { reason: 'expired' };
      if (error instanceof errors.JWSSignatureVerificationFailed)
        return { reason: 'signature' };
      if (
        error instanceof errors.JWTClaimValidationFailed ||
        error instanceof errors.JOSEAlgNotAllowed
      )
        return { reason: 'claims' };
      return { reason: 'malformed' };
    }
  }
}
