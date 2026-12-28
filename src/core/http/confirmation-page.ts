import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function loadConfirmationPage(directory: string, filename: string) {
  const html = readFileSync(
    join(directory, 'assets', filename),
    'utf8',
  ).replaceAll('\r\n', '\n');

  const script = html.match(/<script>([\s\S]+)<\/script>/)?.[1];

  if (!script) throw new Error(`Missing confirmation script in ${filename}`);

  const hash = createHash('sha256').update(script).digest('base64');
  const csp = `default-src 'none'; script-src 'sha256-${hash}'; connect-src 'self'; frame-ancestors 'none'`;

  return { html, csp };
}
