/**
 * .env.production.local holds the live settings. It is read only by the setup, backup and restore
 * commands; development, builds and tests never load it.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'dotenv';

export const PRODUCTION_ENV_FILE = path.resolve(import.meta.dirname, '..', '.env.production.local');

const secret = (bytes: number) => randomBytes(bytes).toString('base64url');

const template = () => `# Live settings for Global Book Club. NEVER commit, send or paste this file.
# Copy the same values into Vercel (Settings > Environment Variables, Production only).

# ---------- FILL THESE IN ----------

# Supabase > Connect (top of the page) > Transaction pooler (port 6543). Put your database password in it.
DATABASE_URL=

# Supabase > Connect > Session pooler (port 5432). Same password. Not "Direct connection".
DIRECT_URL=

# Supabase > Project Settings > Data API, or the Connect dialog: https://<project-ref>.supabase.co
SUPABASE_URL=

# Supabase > Project Settings > API Keys > Publishable key (starts sb_publishable_)
SUPABASE_PUBLISHABLE_KEY=

# Supabase > Project Settings > API Keys > Secret keys (starts sb_secret_)
SUPABASE_SECRET_KEY=

# The email address you will log in with as the admin.
ADMIN_EMAIL=

# ---------- ALREADY FILLED IN ----------

ADMIN_NAME=Librarian
# Temporary: you are asked to change it the first time you log in.
ADMIN_INITIAL_PASSWORD=${secret(15)}
JWT_SECRET=${secret(48)}
CRON_SECRET=${secret(32)}

# ---------- OPTIONAL ----------

APP_URL=
BREVO_API_KEY=
EMAIL_FROM=
EMAIL_FROM_NAME=
`;

/** Creates the file with fresh secrets. Never overwrites one that is there. */
export function createProductionEnv(file = PRODUCTION_ENV_FILE): boolean {
  if (existsSync(file)) return false;
  writeFileSync(file, template(), { flag: 'wx', mode: 0o600 });
  return true;
}

const KEYS = [
  'DATABASE_URL', 'DIRECT_URL', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY', 'ADMIN_EMAIL',
  'ADMIN_NAME', 'ADMIN_INITIAL_PASSWORD', 'JWT_SECRET', 'CRON_SECRET', 'APP_URL', 'BREVO_API_KEY', 'EMAIL_FROM',
  'EMAIL_FROM_NAME', 'DB_POOL_MAX', 'DATABASE_TLS_UNVERIFIED',
];

/**
 * Puts the file's settings into this process. Every known name is set, even when blank, so that
 * nothing from a local .env can fill a gap.
 */
export function loadSettings(file: string, required: string[]): void {
  const values = parse(readFileSync(file));
  const blank = required.filter((name) => !values[name]?.trim());
  if (blank.length) throw new Error(`Fill in these in ${file}:\n  ${blank.join('\n  ')}`);
  for (const name of KEYS) process.env[name] = values[name]?.trim() ?? '';
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
}

/** The value after `--name`, or undefined. */
export const option = (name: string) => {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
};
