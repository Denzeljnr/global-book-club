// Draws the original covers in public/covers (committed, so run only when books change). Each genre
// has its own geometric motif, and each book varies it, so no two are alike.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { SeedBook } from '@/server/seed';

const root = path.resolve(import.meta.dirname, '..');
const books = JSON.parse(await readFile(path.join(root, 'seed', 'books.json'), 'utf8')) as SeedBook[];
await mkdir(path.join(root, 'public', 'covers'), { recursive: true });

// Cloth colours by genre; every one carries the paper text at well over 4.5:1.
const CLOTH: Record<string, string[]> = {
  adventure: ['#1f4a4a', '#173f57', '#4f3a16'],
  drama: ['#5c2a2a', '#4a1f3a', '#6b3a1c'],
  'essays-and-philosophy': ['#454527', '#3c4248', '#5a3f2a'],
  gothic: ['#2e2633', '#3a1c22', '#1c2b2a'],
  mystery: ['#22303f', '#243d2f', '#40263a'],
  poetry: ['#54431f', '#3f4a2c', '#5b3a46'],
  romance: ['#5a3247', '#6a2e2e', '#30465a'],
  'science-fiction': ['#1e3b2c', '#1f2a52', '#3b2552'],
};
const GOLD = '#d9b877';
const PAPER = '#f3efe4';
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const times = <T>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i)).join('');
const line = (d: string, width = 2, opacity = 0.9) =>
  `<path d="${d}" fill="none" stroke="${GOLD}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}"/>`;
const ring = (x: number, y: number, r: number, width = 1.6, opacity = 0.9) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${GOLD}" stroke-width="${width}" opacity="${opacity}"/>`;
const dot = (x: number, y: number, r: number) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${GOLD}"/>`;

// Motifs are drawn around (0, 0), within about 90 units each way. `n` is the book's own number.
const MOTIF: Record<string, (n: number) => string> = {
  // A compass rose over a swell.
  adventure: (n) =>
    ring(0, -14, 52) +
    times(8, (i) => {
      const a = (i * Math.PI) / 4 + (n % 3) * 0.13;
      const r = i % 2 ? 40 : 68;
      return line(`M0 -14L${(Math.cos(a) * r).toFixed(1)} ${(-14 + Math.sin(a) * r).toFixed(1)}`, i % 2 ? 1.4 : 2.6);
    }) +
    times(3, (i) => line(`M-84 ${56 + i * 13}q21 -${10 + (n % 3) * 3} 42 0t42 0t42 0t42 0`, 1.8, 0.8 - i * 0.2)),
  // Curtains drawn back from a single light.
  drama: (n) =>
    line('M-86 -76H86', 3) +
    [-1, 1].map((s) => times(4, (i) => line(`M${s * (80 - i * 15)} -76C${s * (84 - i * 12)} -20 ${s * (58 - i * 6)} 18 ${s * 82} ${52 + i * 7}`, 1.8))).join('') +
    ring(0, 2 + (n % 4) * 6, 13, 2.2) + line('M-46 80H46', 2),
  // Nested frames, turned a little: one idea inside another.
  'essays-and-philosophy': (n) =>
    times(5, (i) => {
      const size = 150 - i * 28;
      return `<rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" fill="none" stroke="${GOLD}" stroke-width="1.6" transform="rotate(${i * (6 + (n % 4) * 4)})" opacity="${0.5 + i * 0.1}"/>`;
    }) + dot(0, 0, 5),
  // A pointed arch with a moon in it.
  gothic: (n) =>
    line('M-58 84V-6C-58 -50 -26 -76 0 -90C26 -76 58 -50 58 -6V84', 2.6) +
    line('M-42 84V-4C-42 -38 -18 -60 0 -72C18 -60 42 -38 42 -4V84', 1.2, 0.7) +
    `<path d="M${6 + (n % 3) * 4} -40a26 26 0 1 0 0 50a32 32 0 0 1 0 -50z" fill="${PAPER}" opacity=".85"/>` +
    times(3, (i) => line(`M${-30 + i * 30} 84V${40 - ((n + i) % 3) * 9}`, 1.6, 0.8)),
  // A keyhole in a lamp's rays.
  mystery: (n) =>
    times(16, (i) => {
      const a = (i * Math.PI) / 8 + (n % 5) * 0.07;
      return line(`M${(Math.cos(a) * 58).toFixed(1)} ${(Math.sin(a) * 58).toFixed(1)}L${(Math.cos(a) * (i % 2 ? 72 : 88)).toFixed(1)} ${(Math.sin(a) * (i % 2 ? 72 : 88)).toFixed(1)}`, 1.5, 0.7);
    }) + ring(0, 0, 46, 2) + `<path d="M0 -24a14 14 0 0 1 7 26l7 26h-28l7 -26a14 14 0 0 1 7 -26z" fill="${GOLD}"/>`,
  // A sprig of leaves.
  poetry: (n) =>
    line(`M${-6 + (n % 3) * 6} 86C-14 30 18 -20 4 -84`, 2.2) +
    times(6, (i) => {
      const y = 58 - i * 26;
      const s = (i + n) % 2 ? 1 : -1;
      const x = i < 3 ? -4 : 6;
      return `<path d="M${x} ${y}q${s * 20} -30 ${s * 54} -20q${s * -14} 30 ${s * -54} 20z" fill="${GOLD}" opacity="${0.5 + (i % 3) * 0.17}"/>`;
    }),
  // Two rings linked, in a wreath of dots.
  romance: (n) =>
    ring(-19, 0, 34, 3) + ring(19, 0, 34, 3) +
    times(24, (i) => {
      const a = (i * Math.PI) / 12;
      return dot(Math.cos(a) * 80, Math.sin(a) * 80, (i + n) % 3 === 0 ? 3.4 : 1.8);
    }),
  // Orbits and their worlds.
  'science-fiction': (n) =>
    times(3, (i) => `<ellipse rx="${86 - i * 6}" ry="${24 + i * 8}" fill="none" stroke="${GOLD}" stroke-width="1.5" transform="rotate(${(n % 60) + i * 60})"/>`) +
    dot(0, 0, 17) + dot(60 - (n % 40), -54, 5) + dot(-66, 46 - (n % 30), 3.4) + dot(38, 68, 2.4),
};

function wrap(title: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of title.split(' ')) {
    const last = lines.at(-1);
    if (last && `${last} ${word}`.length <= width) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

const seen = new Map<string, number>();
for (const book of books) {
  const index = seen.get(book.genre) ?? 0;
  seen.set(book.genre, index + 1);
  const number = [...book.slug].reduce((sum, c) => sum * 31 + c.charCodeAt(0), 7) % 997;
  const colours = CLOTH[book.genre] ?? ['#33403a'];
  const lines = wrap(book.title, book.title.length > 30 ? 17 : 14);
  const size = lines.length > 3 ? 27 : 33;
  // Titles sit at the head or, on every other book of a genre, at the foot.
  const low = index % 2 === 1;
  const height = lines.length * size * 1.16;
  const top = low ? 418 - height : 62;
  const title = lines
    .map((text, i) => `<text x="169" y="${(top + size * 0.8 + i * size * 1.16).toFixed(0)}" font-size="${size}">${escape(text)}</text>`)
    .join('');
  const motif = low ? (top - 30) / 2 + 30 : (top + height + 40 + 396) / 2;
  const scale = Math.min(1, (low ? top - 70 : 396 - top - height - 40) / 190).toFixed(2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 480" role="img">
<title>${escape(book.title)} by ${escape(book.author)}</title>
<rect width="320" height="480" fill="${colours[index % colours.length]}"/>
<rect width="18" height="480" fill="#000" opacity=".22"/>
<rect x="18" width="2" height="480" fill="#fff" opacity=".12"/>
<rect x="34" y="24" width="270" height="432" fill="none" stroke="${GOLD}" stroke-width="1.5" opacity=".75"/>
<rect x="40" y="30" width="258" height="420" fill="none" stroke="${GOLD}" stroke-width=".7" opacity=".5"/>
<g transform="translate(169 ${motif.toFixed(0)}) scale(${scale})">${MOTIF[book.genre]?.(number) ?? ring(0, 0, 50)}</g>
<g fill="${PAPER}" font-family="Georgia, 'Times New Roman', serif" text-anchor="middle">${title}
<text x="169" y="440" font-size="17" font-style="italic">${escape(book.author)}</text></g>
</svg>
`;
  await writeFile(path.join(root, 'public', 'covers', `${book.slug}.svg`), svg);
}
// The shelf takes each spine's colour from its cover.
const spines = Object.fromEntries(books.map((b) => [`/covers/${b.slug}.svg`, CLOTH[b.genre]![books.filter((o) => o.genre === b.genre).indexOf(b) % 3]!]).sort());
await writeFile(path.join(root, 'src', 'lib', 'cover-colours.json'), `${JSON.stringify(spines, null, 2)}\n`);
console.log(`${books.length} covers written`);
