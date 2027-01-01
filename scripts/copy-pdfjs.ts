// The PDF reader loads its worker from our own origin (required by the Content Security Policy).
import { cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const source = path.dirname(require.resolve('pdfjs-dist/package.json'));
const target = path.resolve(import.meta.dirname, '..', 'public', 'pdfjs');
await mkdir(target, { recursive: true });
await cp(path.join(source, 'build', 'pdf.worker.min.mjs'), path.join(target, 'pdf.worker.min.mjs'));
