// Draws the original typographic covers in public/covers (committed, so run only when books change).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SeedBook } from '@/server/seed';

const root = path.resolve(import.meta.dirname, '..');
const books = JSON.parse(await readFile(path.join(root, 'seed', 'books.json'), 'utf8')) as SeedBook[];
await mkdir(path.join(root, 'public', 'covers'), { recursive: true });

// Cloth colours by genre; every one carries the paper text at well over 4.5:1.
const CLOTH: Record<string, string> = {
  adventure: '#1f4a4a', drama: '#5c2a2a', 'essays-and-philosophy': '#4a4a42', gothic: '#2e2633',
  mystery: '#22303f', poetry: '#54431f', romance: '#5a3247', 'science-fiction': '#1e3b2c',
};
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');

function wrap(title: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of title.split(' ')) {
    const last = lines.at(-1);
    if (last && `${last} ${word}`.length <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

for (const book of books) {
  const lines = wrap(book.title, book.title.length > 30 ? 16 : 13);
  const size = lines.length > 3 ? 30 : 36;
  const title = lines
    .map((line, i) => `<text x="46" y="${92 + i * size * 1.18}" font-size="${size}">${escape(line)}</text>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 480" role="img">
<title>${escape(book.title)} by ${escape(book.author)}</title>
<rect width="320" height="480" fill="${CLOTH[book.genre] ?? '#33403a'}"/>
<rect width="18" height="480" fill="#000" opacity=".22"/>
<rect x="32" y="28" width="262" height="424" fill="none" stroke="#d9cdb4" stroke-width="1.5" opacity=".7"/>
<g fill="#f3efe4" font-family="Georgia, 'Times New Roman', serif">${title}
<text x="46" y="430" font-size="19" font-style="italic">${escape(book.author)}</text></g>
<path d="M46 392h64" stroke="#d9cdb4" stroke-width="3"/>
</svg>
`;
  await writeFile(path.join(root, 'public', 'covers', `${book.slug}.svg`), svg);
}
console.log(`${books.length} covers written`);
