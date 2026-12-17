import { Inject, Injectable } from '@nestjs/common';
import { parse, serialize } from 'cookie';
import { errors, jwtVerify, SignJWT } from 'jose';
import { getDomain } from 'tldts';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { ApiError } from '../common/api-error.js';
import { AuthAuditService, type AuthAuditContext } from './auth-audit.service.js';
import { refresh } from './auth.api.js';
import { JWT_TTL } from './auth.constants.js';

type TokenUse = keyof typeof JWT_TTL;
type VerificationFailure = 'missing' | 'malformed' | 'signature' | 'expired' | 'claims' | 'token_use';
const cookieNames = { access: 'access_token', refresh: 'refresh_token' } as const;
const cookiePaths = { access: '/', refresh: refresh.path } as const;
const clockTolerance = 30;

function site(value: string) {
  const { protocol, hostname } = new URL(value);
  return `${protocol}//${getDomain(hostname, { allowPrivateDomains: true }) ?? hostname}`;
}

@Injectable()
export class SessionTokenService {
  private readonly settings: AppConfig['authentication'];
  private readonly sameSite: 'strict' | 'none';

  constructor(@Inject(APP_CONFIG) config: AppConfig, private readonly audit: AuthAuditService) {
    this.settings = config.authentication;
    this.sameSite = typeof config.corsOrigin === 'string' && site(config.corsOrigin) !== site(config.publicBaseUrl) ? 'none' : 'strict';
  }

  private key(use: TokenUse) {
    return use === 'access' ? this.settings.accessSecret : this.settings.refreshSecret;
  }

  async issue(userId: string, context: AuthAuditContext) {
    const now = Math.floor(Date.now() / 1000);
    const sign = (use: TokenUse) => new SignJWT({ token_use: use })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(userId)
      .setIssuer(this.settings.issuer)
      .setAudience(this.settings.audience)
      .setIssuedAt(now)
      .setExpirationTime(now + JWT_TTL[use])
      .sign(this.key(use));

    try {
      const [access, refresh] = await Promise.all([sign('access'), sign('refresh')]);
      return [this.cookie('access', access, now), this.cookie('refresh', refresh, now)];
    } catch {
      this.audit.event('auth_token_signing', 'failed', context);
      throw new ApiError(503, 'service_unavailable');
    }
  }

  clear() {
    return [this.cookie('access', '', 0), this.cookie('refresh', '', 0)];
  }

  private cookie(use: TokenUse, token: string, issuedAt: number) {
    return serialize(cookieNames[use], token, {
      httpOnly: true,
      secure: true,
      sameSite: this.sameSite,
      path: cookiePaths[use],
      maxAge: token ? JWT_TTL[use] : 0,
      expires: new Date(token ? (issuedAt + JWT_TTL[use]) * 1000 : 0),
    });
  }

  async verify(cookieHeader: string | undefined, use: TokenUse): Promise<{ userId: string } | { reason: VerificationFailure }> {
    const token = parse(cookieHeader ?? '')[cookieNames[use]];
    if (!token) return { reason: 'missing' };

    try {
      const { payload } = await jwtVerify(token, this.key(use), {
        algorithms: ['HS256'],
        issuer: this.settings.issuer,
        audience: this.settings.audience,
        requiredClaims: ['sub', 'iat', 'exp', 'token_use'],
        clockTolerance,
      });
      if (payload.token_use !== use) return { reason: 'token_use' };
      if (!payload.sub?.trim() || payload.aud !== this.settings.audience
        || typeof payload.iat !== 'number' || !Number.isSafeInteger(payload.iat)
        || typeof payload.exp !== 'number' || !Number.isSafeInteger(payload.exp) || payload.exp <= payload.iat
        || payload.iat > Math.floor(Date.now() / 1000) + clockTolerance) return { reason: 'claims' };
      return { userId: payload.sub };
    } catch (error) {
      if (error instanceof errors.JWTExpired) return { reason: 'expired' };
      if (error instanceof errors.JWSSignatureVerificationFailed) return { reason: 'signature' };
      if (error instanceof errors.JWTClaimValidationFailed || error instanceof errors.JOSEAlgNotAllowed) return { reason: 'claims' };
      return { reason: 'malformed' };
    }
  }
}
