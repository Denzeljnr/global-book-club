// Usage: tsx scripts/with-db.ts <next|prisma|tsx> [...args]
import 'dotenv/config';
import { startLocalDatabase } from './local-db';
import { localDatabaseUrl } from './local-db-url';
import { run } from './run';

const [command, ...args] = process.argv.slice(2);
if (!command) throw new Error('Nothing to run');

let stop = async () => {};
if (!process.env.DATABASE_URL) {
  stop = await startLocalDatabase();
  process.env.DATABASE_URL = localDatabaseUrl();
}
// Ctrl+C reaches the child too; wait for it to exit, then stop the database.
process.on('SIGINT', () => {});
process.on('SIGTERM', () => {});
let code = 1;
try {
  code = await run(command, args);
} finally {
  await stop();
}
process.exit(code);
