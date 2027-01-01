// npm run restore -- <backup folder> --confirm [--local]
import { existsSync } from 'node:fs';
import path from 'node:path';
import { target } from './target';
import { restore } from './backup-lib';
import { run } from './run';

const directory = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : '';
if (!directory || !existsSync(path.join(directory, 'manifest.json'))) {
  console.error('Usage: npm run restore -- <backup folder> --confirm [--local]');
  process.exit(1);
}
const { label, connection, stop } = await target();
try {
  if (!process.argv.includes('--confirm')) {
    console.error(`This replaces EVERYTHING in ${label}. Add --confirm to go ahead.`);
    process.exitCode = 1;
  } else {
    if ((await run('prisma', ['migrate', 'deploy'])) !== 0) throw new Error('Migrations failed');
    console.log(`Restoring into ${label}…`);
    const manifest = await restore(connection, directory);
    console.log(`Restored the backup taken ${manifest.createdAt}.`);
  }
} finally {
  await stop();
}
