import { localDatabaseUrl } from '../scripts/local-db-url.ts';

export const TEST_WORKERS = 4;

/** Tests always use their own databases (one per worker), never the development one. */
export function testDatabaseUrl(worker: number): string {
  const url = new URL(process.env.DATABASE_URL_TEST || localDatabaseUrl('gbc_test'));
  url.pathname = `${url.pathname}_${worker}`;
  return url.toString();
}
