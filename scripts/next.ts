// Runs the Next.js CLI with local settings only. It never loads .env.production.local.
import { config } from 'dotenv';
import { run } from './run';

config({ path: ['.env.local', '.env'], quiet: true });
process.exit(await run('next', process.argv.slice(2)));
