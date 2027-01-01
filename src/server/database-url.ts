import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Supabase's public root certificate, downloaded from the dashboard (see docs/DEPLOY.md). */
export const CA_FILE = path.join('certs', 'supabase-ca.crt');

type Ssl = { ca: string; rejectUnauthorized: true } | { rejectUnauthorized: false };

function readCertificate(file: string): string | null {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * TLS for Supabase's poolers. Their certificates come from Supabase's own authority, so that
 * certificate must be in the project. Without it the connection is refused, unless
 * DATABASE_TLS_UNVERIFIED=1 explicitly accepts encryption without checking who is answering.
 */
export function connectionOptions(url: string, caFile = path.resolve(CA_FILE)): { connectionString: string; ssl?: Ssl } {
  const parsed = new URL(url);
  if (!/\.supabase\.(com|co)$/.test(parsed.hostname)) return { connectionString: url };
  // Settings in the address would override the ones below.
  for (const name of ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey']) parsed.searchParams.delete(name);
  const connectionString = parsed.toString();
  const ca = readCertificate(caFile);
  if (ca?.trim()) return { connectionString, ssl: { ca, rejectUnauthorized: true } };
  if (process.env.DATABASE_TLS_UNVERIFIED !== '1') {
    throw new Error(`${CA_FILE} is missing. Download the certificate from Supabase (see docs/DEPLOY.md) and save it there.`);
  }
  console.warn('DATABASE_TLS_UNVERIFIED=1: the database server is not being verified.');
  return { connectionString, ssl: { rejectUnauthorized: false } };
}

/** Problems with a pair of hosted connection strings. Never includes the strings themselves. */
export function databaseUrlProblems(appUrl: string, directUrl: string): string[] {
  const problems: string[] = [];
  for (const [name, value, port] of [['DATABASE_URL', appUrl, '6543'], ['DIRECT_URL', directUrl, '5432']] as const) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      problems.push(`${name}: not a valid connection string (percent-encode special characters in the password)`);
      continue;
    }
    if (/^db\..+\.supabase\.co$/.test(url.hostname)) {
      problems.push(`${name}: this is the IPv6 "Direct connection". Use the ${port === '6543' ? 'Transaction' : 'Session'} pooler string`);
    } else if (url.hostname.endsWith('.pooler.supabase.com') && url.port !== port) {
      problems.push(`${name}: use the ${port === '6543' ? 'Transaction' : 'Session'} pooler (port ${port})`);
    }
    if (value.includes('[YOUR-PASSWORD]')) problems.push(`${name}: replace [YOUR-PASSWORD] with the database password`);
  }
  return problems;
}

/** A key that must never be sent to a browser: a new secret key, or a legacy service_role token. */
export function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const payload = key.split('.')[1];
  if (!payload) return false;
  try {
    return (JSON.parse(Buffer.from(payload, 'base64url').toString()) as { role?: string }).role === 'service_role';
  } catch {
    return false;
  }
}
