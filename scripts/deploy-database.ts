// Used by the Vercel build. Only production deployments may change the database.
import { run } from './run';

const hosted = process.env.VERCEL || process.env.VERCEL_ENV;
if (hosted && process.env.VERCEL_ENV !== 'production') {
  console.log('Preview deployment: skipping migrations and seed.');
} else {
  const code = (await run('prisma', ['migrate', 'deploy'])) || (await run('tsx', ['scripts/seed.ts']));
  process.exit(code);
}
