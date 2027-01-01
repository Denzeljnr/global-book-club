/** Supabase's poolers expect TLS, and their certificates are issued by Supabase's own authority. */
export function connectionOptions(url: string): { connectionString: string; ssl?: { rejectUnauthorized: false } } {
  const parsed = new URL(url);
  if (!/\.supabase\.(com|co)$/.test(parsed.hostname)) return { connectionString: url };
  // "sslmode" in the address would override the setting below.
  parsed.searchParams.delete('sslmode');
  return { connectionString: parsed.toString(), ssl: { rejectUnauthorized: false } };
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
