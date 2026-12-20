import 'reflect-metadata';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before } from 'node:test';
import { promisify } from 'node:util';
import { Test } from '@nestjs/testing';
import { AppModule } from '../dist/app.module.js';
import { loadConfig } from '../dist/config.js';
import { configureApp } from '../dist/configure-app.js';
import { DatabaseService } from '../dist/database/database.service.js';
import { SMTP_MAILER } from '../dist/mail/smtp.module.js';
import { authenticationEnv } from './env.js';

const directory = await mkdtemp(join(tmpdir(), 'api-tests-'));
const template = join(directory, 'template.sqlite');

before(async () => {
  const npmPath = process.env.npm_execpath;
  const args = ['run', 'db:migrate'];
  await promisify(execFile)(npmPath ? process.execPath : 'npm', npmPath ? [npmPath, ...args] : args, {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, DATABASE_PATH: template },
  });
});
after(() => rm(directory, { recursive: true, force: true }));

export async function createTestApp(context, { env, imports = [], controllers = [] } = {}) {
  const database = join(directory, `${randomUUID()}.sqlite`);
  await copyFile(template, database);
  const config = loadConfig({
    ...authenticationEnv(),
    PUBLIC_BASE_URL: 'https://api.example.test',
    REGISTRATION_HMAC_KEY: randomBytes(32).toString('base64url'),
    ...env,
    DATABASE_PATH: database,
  });
  const mailbox = [];
  const sendMail = context.mock.fn(async message => { mailbox.push(message); });
  const module = await Test.createTestingModule({ imports: [AppModule.forRoot(config), ...imports], controllers })
    .overrideProvider(SMTP_MAILER).useValue(sendMail)
    .compile();
  const app = module.createNestApplication({ bodyParser: false, logger: false, forceCloseConnections: true });
  context.after(() => app.close());
  configureApp(app, config);
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();

  async function request(path, { method = 'POST', payload, rawBody, headers = {} } = {}) {
    const body = rawBody ?? JSON.stringify(payload);
    const response = await fetch(origin + path, {
      method,
      headers: {
        ...(config.trustProxy ? { 'X-Forwarded-Proto': 'https' } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body,
      signal: AbortSignal.timeout(6000),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: response.headers.get('content-type')?.includes('application/json') ? JSON.parse(text) : text,
      headers: response.headers,
      cookies: response.headers.getSetCookie(),
    };
  }

  return { app, config, db: app.get(DatabaseService).client, mailbox, sendMail, request };
}
