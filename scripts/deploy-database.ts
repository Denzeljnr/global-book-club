// Used by the Vercel build. Only production deployments may change the database.
import { run } from './run';

if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
  console.log('Preview deployment: skipping migrations and seed.');
} else {
  const code = (await run('prisma', ['migrate', 'deploy'])) || (await run('tsx', ['scripts/seed.ts']));
  process.exit(code);
}
