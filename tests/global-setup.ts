import { Client } from 'pg';
import { startLocalDatabase } from '../scripts/local-db';
import { run } from '../scripts/run';
import { TEST_WORKERS, testDatabaseUrl } from './test-env';

const name = (url: string) => new URL(url).pathname.slice(1);

export default async function setup() {
  const stop = process.env.DATABASE_URL_TEST ? async () => {} : await startLocalDatabase([]);
  const maintenance = new URL(testDatabaseUrl(1));
  maintenance.pathname = '/postgres';
  const client = new Client({ connectionString: maintenance.toString() });
  await client.connect();
  const databases = Array.from({ length: TEST_WORKERS }, (_, i) => name(testDatabaseUrl(i + 1)));
  for (const database of databases) {
    await client.query(`DROP DATABASE IF EXISTS ${client.escapeIdentifier(database)} WITH (FORCE)`);
  }
  await client.query(`CREATE DATABASE ${client.escapeIdentifier(databases[0]!)}`);
  const env = { ...process.env, DATABASE_URL: testDatabaseUrl(1), DIRECT_URL: testDatabaseUrl(1) };
  if ((await run('prisma', ['migrate', 'deploy'], env)) !== 0) throw new Error('Test database migration failed');
  for (const database of databases.slice(1)) {
    await client.query(`CREATE DATABASE ${client.escapeIdentifier(database)} TEMPLATE ${client.escapeIdentifier(databases[0]!)}`);
  }
  await client.end();
  return stop;
}
