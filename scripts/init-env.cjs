const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} = require('node:fs');

const cert = '.local-tls/localhost.crt';
const key = '.local-tls/localhost.key';

if (!existsSync(cert) && !existsSync(key)) {
  mkdirSync('.local-tls', { recursive: true, mode: 0o700 });
  execFileSync('openssl', [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '365',
    '-keyout',
    key,
    '-out',
    cert,
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ]);
  console.log('Created a local HTTPS certificate.');
}

const template = readFileSync('.env.example', 'utf8');
const env = template.replace(
  /^([A-Z_]+_(?:SECRET|KEY))=$/gm,
  (_, name) => `${name}=${randomBytes(32).toString('base64url')}`,
);

try {
  writeFileSync('.env', env, { flag: 'wx', mode: 0o600 });
  console.log('Created .env with separate local secrets.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Keeping existing .env.');
}
