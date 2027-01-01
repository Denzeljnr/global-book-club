export const LOCAL_PORT = 54329;
export const LOCAL_PASSWORD = 'local-only';

export function localDatabaseUrl(database = 'gbc'): string {
  return `postgresql://postgres:${LOCAL_PASSWORD}@127.0.0.1:${LOCAL_PORT}/${database}`;
}
