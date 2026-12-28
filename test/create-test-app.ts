import { randomUUID } from 'node:crypto';
import { Controller, Get, Req, type Type } from '@nestjs/common';
import { ConfigService as NestConfigService } from '@nestjs/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import {
  initializeTransactionalContext,
  StorageDriver,
} from 'typeorm-transactional';
import { AppModule } from '@/core/app/app.module';
import { configureApp, createAdapter } from '@/core/app/configure-app';
import { ConfigService } from '@/core/config/config.service';
import type { Config } from '@/core/config/config.types';
import { validateConfig } from '@/core/config/config.validation';
import {
  Access,
  type AuthenticatedRequest,
} from '@/core/http/decorators/access.decorator';
import { SMTP_MAILER, type SendMail } from '@/core/mail/smtp';
import { AuthModule } from '@/modules/auth/auth.module';
import { LoginChallenge } from '@/modules/auth/authentication/entities/login-challenge.entity';
import { RegistrationChallenge } from '@/modules/auth/registration/entities/registration-challenge.entity';
import { User } from '@/modules/users/entities/user.entity';
import { bootstrapId, insertAdmin } from './rbac-fixture';

@Controller()
class ProtectedController {
  @Get('protected')
  @Access({ type: 'permission', permission: 'users', action: 'read' })
  get(@Req() request: AuthenticatedRequest) {
    return { userId: request.userId };
  }
}

const admin = new DataSource({
  type: 'postgres',
  host: process.env.POSTGRES_HOST,
  port: Number(process.env.POSTGRES_PORT),
  username: process.env.POSTGRES_USER,
  password: process.env.POSTGRES_PASSWORD,
  database: 'postgres',
});
let database: string | undefined;
let app: NestFastifyApplication | undefined;
beforeAll(async () => {
  initializeTransactionalContext({ storageDriver: StorageDriver.AUTO });
  await admin.initialize();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  if (database) await admin.query(`DROP DATABASE "${database}"`);
  database = undefined;
});
afterAll(async () => {
  if (admin.isInitialized) await admin.destroy();
});

type RequestOptions = {
  method?: 'GET' | 'POST' | 'OPTIONS' | 'PUT' | 'PATCH' | 'HEAD' | 'DELETE';
  headers?: Record<string, string>;
  payload?: unknown;
  rawBody?: string | Buffer;
};
export type Message = Parameters<SendMail>[0];
export type ApiResponse = Awaited<
  ReturnType<Awaited<ReturnType<typeof createTestApp>>['request']>
>;

export async function createTestApp(
  overrides: Partial<Config> = {},
  controllers: Type[] = [],
  withPolicy = true,
) {
  const name = 'identity_test_' + randomUUID().replaceAll('-', '');
  await admin.query(`CREATE DATABASE "${name}"`);
  database = name;
  const settings = validateConfig({
    ...process.env,
    RBAC_BOOTSTRAP_ADMIN_USER_ID: withPolicy ? bootstrapId : undefined,
    ...overrides,
    POSTGRES_DB: name,
  });
  const config = new ConfigService(
    new NestConfigService<Config, true>(settings),
  );
  const mailbox: Message[] = [];
  const sendMail = jest.fn<ReturnType<SendMail>, Parameters<SendMail>>(
    (message) => {
      mailbox.push(message);
      return Promise.resolve();
    },
  );
  const module = await Test.createTestingModule({
    imports: [AppModule, AuthModule],
    controllers: [ProtectedController, ...controllers],
  })
    .overrideProvider(ConfigService)
    .useValue(config)
    .overrideProvider(SMTP_MAILER)
    .useValue(sendMail)
    .compile();
  const server = module.createNestApplication<NestFastifyApplication>(
    createAdapter(),
    { logger: false, rawBody: true },
  );
  app = server;
  await configureApp(server);
  const db = server.get(DataSource);
  expect(db.options.database).toBe(name);

  if (withPolicy) await insertAdmin(db);

  await server.init();

  async function request(url: string, options: RequestOptions = {}) {
    const payload = options.rawBody ?? JSON.stringify(options.payload);
    const result = await server.inject({
      method: options.method ?? 'POST',
      url,
      remoteAddress: '127.0.0.1',
      headers: {
        'x-forwarded-proto': 'https',
        ...(payload !== undefined
          ? { 'content-type': 'application/json' }
          : {}),
        ...options.headers,
      },
      payload,
    });
    const cookies = result.headers['set-cookie'] ?? [];
    return {
      status: result.statusCode,
      headers: result.headers,
      cookies: Array.isArray(cookies) ? cookies : [cookies],
      text: result.payload,
      raw: result.rawPayload,
      json: <T = unknown>() => result.json<T>(),
    };
  }
  return {
    app: server,
    config,
    db,
    users: db.getRepository(User),
    registrations: db.getRepository(RegistrationChallenge),
    logins: db.getRepository(LoginChallenge),
    mailbox,
    sendMail,
    request,
  };
}

export function otp(message: Message) {
  const match = message.text.match(/\b[0-9]{6}\b/);
  if (!match) throw new Error('Expected a six-digit OTP');
  return match[0];
}
export const wrongCode = (code: string) =>
  code === '000000' ? '000001' : '000000';
export const secondsAgo = (seconds: number) =>
  new Date(Date.now() - seconds * 1000);
