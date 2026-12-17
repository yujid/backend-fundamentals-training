import { resolve } from 'node:path';

export function databaseUrl(path = 'registration.sqlite') {
  if (path === ':memory:') throw new Error('DATABASE_PATH must point to a SQLite file for Prisma migrations');
  return `file:${resolve(path)}`;
}
