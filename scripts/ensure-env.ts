// Creates .env for local development the first time, with fresh random secrets.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const secret = (bytes: number) => randomBytes(bytes).toString('base64url');

export function ensureEnvFile(): void {
  const file = path.resolve(import.meta.dirname, '..', '.env');
  try {
    writeFileSync(
      file,
      [
        '# Local development only. Never commit this file.',
        'DATABASE_URL=',
        `JWT_SECRET=${secret(48)}`,
        `CRON_SECRET=${secret(32)}`,
        'ADMIN_EMAIL=admin@example.com',
        'ADMIN_NAME=Librarian',
        `ADMIN_INITIAL_PASSWORD=${secret(15)}`,
        'APP_URL=http://localhost:3000',
        '',
      ].join('\n'),
      { flag: 'wx', mode: 0o600 }, // never overwrite; readable only by its owner
    );
    console.log('Created .env. Your local admin email and initial password are in that file.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}
