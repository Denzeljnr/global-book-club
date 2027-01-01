import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from './db';
import { ensureBucket } from './adapters/storage';
import { seedAdmin } from './services/accounts';
import { attachFile } from './services/books';
import { getSettings } from './services/cycles';

export const GENRES = [
  ['adventure', 'Adventure'],
  ['drama', 'Drama'],
  ['essays-and-philosophy', 'Essays and Philosophy'],
  ['gothic', 'Gothic'],
  ['mystery', 'Mystery'],
  ['poetry', 'Poetry'],
  ['romance', 'Romance'],
  ['science-fiction', 'Science Fiction'],
] as const;

export type SeedBook = {
  slug: string; title: string; author: string; genre: string; description: string; firstPublished: number; died: number;
};

const root = path.resolve(import.meta.dirname, '..', '..', 'seed');

export async function seedGenres() {
  for (const [slug, name] of GENRES) {
    await db().genre.upsert({ where: { slug }, create: { slug, name }, update: {} });
  }
}

/** Idempotent: existing books (and any changes the admin made to them) are left alone. */
export async function seedBooks(): Promise<{ created: number; files: number; missing: string[] }> {
  // Once the whole list has been added, later runs do nothing.
  if ((await getSettings()).booksSeededAt) return { created: 0, files: 0, missing: [] };
  const books = JSON.parse(await readFile(path.join(root, 'books.json'), 'utf8')) as SeedBook[];
  const genres = new Map((await db().genre.findMany()).map((g) => [g.slug, g.id]));
  let created = 0;
  let files = 0;
  const missing: string[] = [];
  for (const entry of books) {
    let book = await db().book.findUnique({ where: { slug: entry.slug }, select: { id: true, file: { select: { id: true } } } });
    const bytes = book?.file ? null : await readFile(path.join(root, 'books', `${entry.slug}.epub`)).catch(() => null);
    if (!book) {
      book = await db().book.create({
        data: {
          slug: entry.slug,
          title: entry.title,
          author: entry.author,
          genreId: genres.get(entry.genre)!,
          description: entry.description,
          coverImage: `/covers/${entry.slug}.svg`,
          rightsBasis: bytes ? 'public_domain' : 'no_file',
          rightsNote: bytes
            ? `First published ${entry.firstPublished}; author died ${entry.died}. EPUB from Project Gutenberg, unmodified.`
            : null,
          externalUrl: bytes ? null : 'https://www.gutenberg.org/',
        },
        select: { id: true, file: { select: { id: true } } },
      });
      created += 1;
    }
    if (!book.file) {
      if (bytes) {
        await attachFile(book.id, bytes, `${entry.slug}.epub`);
        files += 1;
      } else missing.push(entry.slug);
    }
  }
  await db().appSetting.update({ where: { id: 1 }, data: { booksSeededAt: new Date() } });
  return { created, files, missing };
}

export async function seedAll(): Promise<void> {
  await ensureBucket();
  await getSettings();
  await seedGenres();
  console.log(
    await seedAdmin({
      email: process.env.ADMIN_EMAIL,
      name: process.env.ADMIN_NAME,
      password: process.env.ADMIN_INITIAL_PASSWORD,
    }),
  );
  const result = await seedBooks();
  console.log(`Books: ${result.created} added, ${result.files} files stored.`);
  if (result.missing.length) console.log(`Books without a file: ${result.missing.join(', ')}`);
}
