// Starts PostgreSQL (if DATABASE_URL is not set), applies migrations, seeds, then runs `next dev`.
import { startApp } from './start-app';

await startApp('dev');
