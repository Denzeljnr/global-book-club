import { existsSync, rmSync } from 'node:fs';
import { stopLocalDatabase } from '../../scripts/local-db';
import { DATABASE_MARKER } from './config';

// Playwright force-stops the web server on Windows, so it cannot stop the database itself.
export default async function teardown() {
  if (!existsSync(DATABASE_MARKER)) return;
  rmSync(DATABASE_MARKER);
  await stopLocalDatabase();
}
