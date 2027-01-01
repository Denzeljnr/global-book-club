import { testDatabaseUrl } from './test-env';

const worker = Number(process.env.VITEST_POOL_ID || 1);

Object.assign(process.env, {
  DATABASE_URL: testDatabaseUrl(worker),
  DB_POOL_MAX: '8',
  JWT_SECRET: 'test-only-secret-test-only-secret-1234',
  CRON_SECRET: 'test-only-cron-secret',
  ADMIN_EMAIL: 'librarian@example.test',
  APP_URL: 'http://localhost:3000',
  SUPABASE_URL: '',
  SUPABASE_PUBLISHABLE_KEY: '',
  SUPABASE_SECRET_KEY: '',
  BREVO_API_KEY: '',
  // Nothing listens here: no test may reach the real Open Library.
  OPEN_LIBRARY_URL: 'http://127.0.0.1:9',
});
