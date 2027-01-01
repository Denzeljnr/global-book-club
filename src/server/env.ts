import { z } from 'zod';
import { localDatabaseUrl } from '../../scripts/local-db-url';
import { databaseUrlProblems, isSecretKey } from './database-url';

const blank = (value: unknown) => (value === '' ? undefined : value);
const optional = z.preprocess(blank, z.string().optional());

const schema = z.object({
  DATABASE_URL: z.preprocess(blank, z.string({ message: 'set it to your PostgreSQL connection string' })),
  JWT_SECRET: z.preprocess(blank, z.string({ message: 'set a long random value' }).min(32, 'use at least 32 characters')),
  CRON_SECRET: z.preprocess(blank, z.string({ message: 'set a long random value' }).min(16, 'use at least 16 characters')),
  APP_URL: z.preprocess(blank, z.url({ message: 'use a full address such as https://example.com' })),
  ADMIN_EMAIL: z.preprocess((v) => (typeof v === 'string' && v ? v.trim().toLowerCase() : undefined), z.email().optional()),
  DB_POOL_MAX: z.preprocess(blank, z.coerce.number().int().min(1).max(20).default(3)),
  SUPABASE_URL: optional,
  SUPABASE_PUBLISHABLE_KEY: optional,
  SUPABASE_SECRET_KEY: optional,
  BREVO_API_KEY: optional,
  /** Changed only by tests, which must not call the real service. */
  OPEN_LIBRARY_URL: z.preprocess(blank, z.url().default('https://openlibrary.org')),
  EMAIL_FROM: optional,
  EMAIL_FROM_NAME: z.preprocess(blank, z.string().default('Global Book Club')),
});

export type Env = z.infer<typeof schema> & { isProduction: boolean };

export function parseEnv(source: Record<string, string | undefined>): Env {
  const isProduction = source.NODE_ENV === 'production';
  const values = { ...source };
  const vercelHost = source.VERCEL_ENV === 'production' ? source.VERCEL_PROJECT_PRODUCTION_URL : source.VERCEL_URL;
  if (!values.APP_URL && vercelHost) values.APP_URL = `https://${vercelHost}`;
  if (!isProduction) {
    // Convenience for local development only. Production never falls back to a default secret.
    values.DATABASE_URL ||= localDatabaseUrl();
    values.APP_URL ||= 'http://localhost:3000';
  }
  const result = schema.safeParse(values);
  const problems = result.success ? [] : result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  if (result.success && result.data.SUPABASE_PUBLISHABLE_KEY && isSecretKey(result.data.SUPABASE_PUBLISHABLE_KEY)) {
    // This key is sent to browsers.
    problems.push('  - SUPABASE_PUBLISHABLE_KEY: this is a secret key. Use the publishable key');
  }
  if (source.VERCEL && result.success) {
    problems.push(...databaseUrlProblems(result.data.DATABASE_URL, source.DIRECT_URL || '').map((p) => `  - ${p}`));
    for (const name of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY'] as const) {
      if (!result.data[name]) problems.push(`  - ${name}: required on Vercel for files and live chat`);
    }
  }
  if (!result.success || problems.length) {
    throw new Error(`Missing or invalid environment variables:\n${problems.join('\n')}\nSee .env.example.`);
  }
  return { ...result.data, isProduction };
}

let cached: Env | undefined;

export function env(): Env {
  return (cached ??= parseEnv(process.env));
}

export function resetEnvCache(): void {
  cached = undefined;
}
