import { QueryFailedError } from 'typeorm';

export function isEmailConflict(error: unknown) {
  return (
    error instanceof QueryFailedError &&
    'constraint' in error &&
    error.constraint === 'users_email_key'
  );
}
