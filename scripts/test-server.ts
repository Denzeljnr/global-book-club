// Serves the production build against a freshly reset database, for the end-to-end tests.
// Everything it needs is set here, so no secrets or .env file are involved.
import { Client } from 'pg';
import { writeFileSync } from 'node:fs';
import { isDatabaseRunning, startLocalDatabase } from './local-db';
import { localDatabaseUrl } from './local-db-url';
import { run } from './run';
import { DATABASE_MARKER, E2E } from '../tests/e2e/config';
import { FAKE_KEYS, startFakeSupabase } from '../tests/fake-supabase';
import { startFakeOpenLibrary } from '../tests/fake-open-library';

// A stand-in Supabase, so the browser tests cover direct uploads, signed downloads and live signals.
const supabase = await startFakeSupabase(E2E.supabasePort);
// And a stand-in Open Library: tests never call the real one.
const openLibrary = await startFakeOpenLibrary(E2E.openLibraryPort);

const url = new URL(process.env.DATABASE_URL_TEST || localDatabaseUrl('gbc_test'));
url.pathname = '/gbc_e2e';
const ownDatabase = !process.env.DATABASE_URL_TEST && !(await isDatabaseRunning());
const stop = process.env.DATABASE_URL_TEST ? async () => {} : await startLocalDatabase([]);
if (ownDatabase) writeFileSync(DATABASE_MARKER, '');

const maintenance = new URL(url);
maintenance.pathname = '/postgres';
const client = new Client({ connectionString: maintenance.toString() });
await client.connect();
await client.query('DROP DATABASE IF EXISTS gbc_e2e WITH (FORCE)');
await client.query('CREATE DATABASE gbc_e2e');
await client.end();

const env: NodeJS.ProcessEnv = {
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: url.toString(),
  DIRECT_URL: url.toString(),
  JWT_SECRET: 'e2e-only-secret-e2e-only-secret-123456',
  CRON_SECRET: 'e2e-only-cron-secret',
  ADMIN_EMAIL: E2E.admin.email,
  ADMIN_NAME: E2E.admin.name,
  ADMIN_INITIAL_PASSWORD: E2E.admin.initialPassword,
  APP_URL: E2E.url,
  SUPABASE_URL: supabase.url,
  SUPABASE_PUBLISHABLE_KEY: FAKE_KEYS.publishable,
  SUPABASE_SECRET_KEY: FAKE_KEYS.secret,
  BREVO_API_KEY: '',
  OPEN_LIBRARY_URL: openLibrary.url,
};
process.on('SIGINT', () => {});
process.on('SIGTERM', () => {});
let code = (await run('prisma', ['migrate', 'deploy'], env)) || (await run('tsx', ['scripts/seed.ts'], env));
if (code === 0) code = await run('next', ['start', '--port', String(E2E.port)], env);
await supabase.stop();
await openLibrary.stop();
await stop();
process.exit(code);
