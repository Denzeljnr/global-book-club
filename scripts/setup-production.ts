// npm run setup:production — prepares the live Supabase project. Safe to run again.
import { randomUUID } from 'node:crypto';
import { CA_FILE, databaseUrlProblems, connectionOptions, isSecretKey } from '@/server/database-url';
import { createProductionEnv, loadSettings, option, PRODUCTION_ENV_FILE } from './production-env';
import { run } from './run';

const file = option('env-file') ?? PRODUCTION_ENV_FILE;

if (createProductionEnv(file)) {
  console.log(`Created ${file}\nFill in the blanks at the top of it, then run this command again.`);
  process.exit(1);
}
try {
  loadSettings(file, [
    'DATABASE_URL', 'DIRECT_URL', 'SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY',
    'ADMIN_EMAIL', 'ADMIN_INITIAL_PASSWORD', 'JWT_SECRET', 'CRON_SECRET',
  ]);
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
const { DATABASE_URL, DIRECT_URL, SUPABASE_PUBLISHABLE_KEY } = process.env as Record<string, string>;
const problems = databaseUrlProblems(DATABASE_URL!, DIRECT_URL!);
if (isSecretKey(SUPABASE_PUBLISHABLE_KEY!)) problems.push('SUPABASE_PUBLISHABLE_KEY holds a secret key. Use the publishable key');
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

// Imported only now, so that nothing reads the settings before they are loaded.
const { db, disconnectDb } = await import('@/server/db');
const { env } = await import('@/server/env');
const { seedAll } = await import('@/server/seed');
const { checks } = await import('./production-checks');

env();
if (!connectionOptions(DATABASE_URL!).ssl?.rejectUnauthorized) {
  console.log(`Note: ${CA_FILE} is missing, so the database connection is encrypted but the server is not verified.`);
}
console.log('1. Applying database migrations');
if ((await run('prisma', ['migrate', 'deploy'])) !== 0) process.exit(1);

console.log('2. Creating the private storage bucket, starter books and admin');
let failed = 0;
try {
  await seedAll();

  console.log('3. Testing');
  for (const [name, check] of checks({ db, runId: randomUUID(), direct: connectionOptions(DIRECT_URL!) })) {
    try {
      await check();
      console.log(`  ok      ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`  FAILED  ${name}: ${(error as Error).message}`);
    }
  }
} finally {
  await disconnectDb();
}
console.log(failed ? `\n${failed} check(s) failed. Fix them and run this command again.` : '\nProduction is ready.');
process.exit(failed ? 1 : 0);
