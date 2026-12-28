export type ConfirmationMethod = 'otp' | 'magic_link';

export interface Config {
  PORT: number;
  HOST: string;
  NODE_ENV: 'development' | 'production' | 'test';
  COOKIE_SECRET: string;
  HEALTH_CHECK_ENABLED: boolean;
  THROTTLE_GLOBAL_TTL: number;
  THROTTLE_GLOBAL_LIMIT: number;
  POSTGRES_HOST: string;
  POSTGRES_PORT: number;
  POSTGRES_USER: string;
  POSTGRES_PASSWORD: string;
  POSTGRES_DB: string;
  POSTGRES_SYNCHRONIZE: boolean;
  POSTGRES_LOGGING: boolean;
  POSTGRES_MIGRATIONS_RUN: boolean;

  PUBLIC_BASE_URL: string;
  PUBLIC_API_BASE_URL: string;
  PHOTO_S3_BUCKET?: string;
  CORS_ORIGIN?: string;
  HTTPS_CERT_PATH?: string;
  HTTPS_KEY_PATH?: string;
  TRUST_PROXY?: string;

  REGISTRATION_EMAIL_CONFIRMATION_ENABLED: boolean;
  REGISTRATION_EMAIL_CONFIRMATION_METHOD: ConfirmationMethod;
  REGISTRATION_HMAC_KEY: string;
  REGISTRATION_RATE_LIMIT: number;
  LOGIN_EMAIL_CONFIRMATION_ENABLED: boolean;
  LOGIN_EMAIL_CONFIRMATION_METHOD: ConfirmationMethod;
  EMAIL_CHANGE_METHOD: ConfirmationMethod;
  EMAIL_CHANGE_HMAC_KEY: string;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  LOGIN_CHALLENGE_HMAC_KEY: string;
  AUTH_AUDIT_HMAC_KEY: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  RBAC_BOOTSTRAP_ADMIN_USER_ID?: string;

  SMTP_HOST: string;
  SMTP_PORT: number;
  SMTP_FROM: string;
  SMTP_SECURE: boolean;
  SMTP_REQUIRE_TLS: boolean;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
}
