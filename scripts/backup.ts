// npm run backup [-- --local]
import path from 'node:path';
import { target } from './target';
import { backup } from './backup-lib';

const { label, connection, stop } = await target();
const directory = path.resolve(import.meta.dirname, '..', 'backups', new Date().toISOString().replace(/[:.]/g, '-'));
try {
  console.log(`Backing up ${label}…`);
  const manifest = await backup(connection, directory);
  const rows = Object.values(manifest.tables).reduce((a, b) => a + b, 0);
  console.log(`Saved ${rows} rows and ${manifest.files.length} stored files to ${directory}`);
  console.log('It contains personal data. Keep it private.');
} finally {
  await stop();
}
