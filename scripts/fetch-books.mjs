// One-off helper: downloads the starter EPUBs from Project Gutenberg into seed/books.
// Already downloaded files are skipped. Seeding itself never needs the network.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const list = JSON.parse(await readFile(path.join(root, 'seed', 'books.json'), 'utf8'));
const dir = path.join(root, 'seed', 'books');
await mkdir(dir, { recursive: true });
const UA = { 'User-Agent': 'book-club-seed-fetcher/1.0' };
const pause = () => new Promise((r) => setTimeout(r, 2500));

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  return rows;
}

function readEntry(zip, wanted) {
  let e = zip.length - 22;
  while (e >= 0 && zip.readUInt32LE(e) !== 0x06054b50) e--;
  let p = zip.readUInt32LE(e + 16);
  for (let i = 0; i < zip.readUInt16LE(e + 10); i++) {
    const nameLen = zip.readUInt16LE(p + 28);
    const name = zip.toString('utf8', p + 46, p + 46 + nameLen);
    if (wanted(name)) {
      const local = zip.readUInt32LE(p + 42);
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + zip.readUInt32LE(p + 20));
      return (zip.readUInt16LE(p + 10) === 8 ? inflateRawSync(data) : data).toString('utf8');
    }
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return '';
}

const norm = (s) => s.normalize('NFKD').replace(/[^a-z0-9 ]/gi, '').toLowerCase();
const res = await fetch('https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv', { headers: UA });
if (!res.ok) throw new Error(`Catalogue download failed: ${res.status}`);
const rows = parseCsv(await res.text());
const col = Object.fromEntries(rows[0].map((name, i) => [name, i]));
const sources = [];
let failed = 0;

for (const book of list) {
  const file = path.join(dir, `${book.slug}.epub`);
  const surname = norm(book.author.split(' ').at(-1));
  const title = norm(book.match ?? book.title);
  const candidates = rows
    .filter((r) => r[col.Type] === 'Text' && r[col.Language] === 'en'
      && norm(r[col.Title]).startsWith(title) && norm(r[col.Authors]).includes(surname))
    .sort((a, b) => a[col.Title].length - b[col.Title].length || Number(a[0]) - Number(b[0]));
  let done = false;
  for (const r of candidates.slice(0, 4)) {
    const url = `https://www.gutenberg.org/ebooks/${r[0]}.epub.noimages`;
    let bytes;
    const exists = await access(file).then(() => true, () => false);
    if (exists) bytes = await readFile(file);
    else {
      await pause();
      const dl = await fetch(url, { headers: UA });
      if (!dl.ok) { console.log(`  ${book.slug}: ${dl.status} for ${url}`); continue; }
      bytes = Buffer.from(await dl.arrayBuffer());
    }
    const opf = readEntry(bytes, (n) => n.endsWith('.opf'));
    const metaTitle = /<dc:title[^>]*>([^<]+)</.exec(opf)?.[1] ?? '';
    const metaAuthor = /<dc:creator[^>]*>([^<]+)</.exec(opf)?.[1] ?? '';
    if (norm(metaTitle).startsWith(title) && norm(metaAuthor).includes(surname)) {
      if (!exists) await writeFile(file, bytes);
      sources.push(`| ${book.title} | ${book.author} | ${book.firstPublished} | ${url} | ${metaTitle.replace(/\s+/g, ' ')} / ${metaAuthor} |`);
      console.log(`ok   ${book.slug} #${r[0]} ${bytes.length}`);
      done = true;
      break;
    }
    console.log(`  ${book.slug}: metadata mismatch "${metaTitle}" / "${metaAuthor}"`);
  }
  if (!done) { failed++; console.log(`FAIL ${book.slug} (${candidates.length} candidates)`); }
}

await writeFile(path.join(root, 'seed', 'SOURCES.md'), [
  '# Starter book sources', '',
  'Downloaded once from Project Gutenberg. Files are unmodified and include the Project Gutenberg licence.',
  'Title and author were checked against each EPUB\'s own metadata.', '',
  '| Title | Author | First published | Source URL | EPUB metadata |', '| --- | --- | --- | --- | --- |',
  ...sources, '',
].join('\n'));
console.log(`${sources.length} ok, ${failed} failed`);
process.exit(failed ? 1 : 0);
