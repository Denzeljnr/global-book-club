import { config } from 'dotenv';
import { ensureEnvFile } from './ensure-env';
import { startLocalDatabase } from './local-db';
import { localDatabaseUrl } from './local-db-url';
import { run } from './run';

export async function startApp(mode: 'dev' | 'start'): Promise<void> {
  ensureEnvFile();
  config({ quiet: true });
  let stop = async () => {};
  if (!process.env.DATABASE_URL) {
    stop = await startLocalDatabase();
    process.env.DATABASE_URL = localDatabaseUrl();
  }
  process.on('SIGINT', () => {});
  process.on('SIGTERM', () => {});
  let code = 1;
  try {
    code = (await run('prisma', ['migrate', 'deploy'])) || (await run('tsx', ['scripts/seed.ts']));
    if (code === 0) {
      if (mode === 'dev') await run('tsx', ['scripts/copy-pdfjs.ts']);
      code = await run('next', [mode, '--port', process.env.PORT || '3000']);
    }
  } finally {
    await stop();
  }
  process.exit(code);
}
