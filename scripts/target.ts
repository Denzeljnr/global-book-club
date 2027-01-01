// Which installation backup and restore work on: the live one, or this computer's with --local.
import { existsSync } from 'node:fs';
import { config } from 'dotenv';
import { connectionOptions } from '@/server/database-url';
import { startLocalDatabase } from './local-db';
import { localDatabaseUrl } from './local-db-url';
import { loadSettings, option, PRODUCTION_ENV_FILE } from './production-env';

export async function target() {
  let stop = async () => {};
  const local = process.argv.includes('--local');
  if (local) {
    config({ quiet: true });
    if (!process.env.DATABASE_URL) {
      stop = await startLocalDatabase();
      process.env.DATABASE_URL = localDatabaseUrl();
    }
  } else {
    const file = option('env-file') ?? PRODUCTION_ENV_FILE;
    if (!existsSync(file)) throw new Error(`${file} does not exist. Use --local for this computer's database.`);
    loadSettings(file, ['DATABASE_URL', 'DIRECT_URL', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY']);
  }
  process.env.JWT_SECRET ||= 'unused-by-backup-and-restore-000000';
  process.env.CRON_SECRET ||= 'unused-by-backup-and-restore';
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL!;
  return { label: local ? 'the local database' : 'PRODUCTION', connection: connectionOptions(url), stop };
}
