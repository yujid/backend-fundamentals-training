import { Injectable } from '@nestjs/common';
import { ConfigService as NestConfigService } from '@nestjs/config';
import type { Config } from './config.types';

@Injectable()
export class ConfigService {
  constructor(private readonly env: NestConfigService<Config, true>) {}

  get<K extends keyof Config>(key: K): Config[K] {
    return this.env.get<Config[K]>(key);
  }

  get registrationMethod() {
    return this.get('REGISTRATION_EMAIL_CONFIRMATION_ENABLED')
      ? this.get('REGISTRATION_EMAIL_CONFIRMATION_METHOD')
      : null;
  }

  get loginMethod() {
    return this.get('LOGIN_EMAIL_CONFIRMATION_ENABLED')
      ? this.get('LOGIN_EMAIL_CONFIRMATION_METHOD')
      : null;
  }
}
