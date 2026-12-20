import { randomBytes } from 'node:crypto';

export function authenticationEnv() {
  const key = () => randomBytes(32).toString('base64url');
  return {
    JWT_ACCESS_SECRET: key(),
    JWT_REFRESH_SECRET: key(),
    LOGIN_CHALLENGE_HMAC_KEY: key(),
    AUTH_AUDIT_HMAC_KEY: key(),
    JWT_ISSUER: 'test-issuer',
    JWT_AUDIENCE: 'test-audience',
  };
}
