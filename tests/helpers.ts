import { randomUUID } from 'node:crypto';
import { db } from '@/server/db';
import { signSession, SESSION_COOKIE } from '@/server/auth/session';
import { seedGenres } from '@/server/seed';

export async function resetDatabase() {
  const tables = await db().$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db().$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  (globalThis as { gbcCycleEnd?: unknown }).gbcCycleEnd = undefined;
  await seedGenres();
}

export async function genreIds(...slugs: string[]) {
  const genres = await db().genre.findMany();
  return slugs.map((slug) => genres.find((g) => g.slug === slug)!.id);
}

export async function createBooks(genre: string, count: number, prefix = genre) {
  const [genreId] = await genreIds(genre);
  const books = [];
  for (let i = 1; i <= count; i++) {
    books.push(
      await db().book.create({ data: { title: `${prefix} ${i}`, author: 'A. Writer', genreId: genreId!, description: 'x' } }),
    );
  }
  return books;
}

let counter = 0;
/** A member row without the cost of password hashing. */
export async function createMember(options: { genres?: string[]; role?: 'member' | 'admin'; name?: string } = {}) {
  counter += 1;
  const ids = options.genres ? await genreIds(...options.genres) : null;
  return db().user.create({
    data: {
      name: options.name ?? `Member ${counter}`,
      email: `member${counter}-${randomUUID().slice(0, 8)}@example.test`,
      passwordHash: 'unused',
      role: options.role ?? 'member',
      ...(ids
        ? {
            preference: {
              create: {
                readingFrequency: 'casual',
                format: 'digital',
                completedAt: new Date(),
                genres: { connect: ids.map((id) => ({ id })) },
              },
            },
          }
        : {}),
    },
  });
}

/** Inserts many members quickly. */
export async function createMembers(count: number, genres: string[]) {
  const members = [];
  for (let i = 0; i < count; i += 20) {
    members.push(
      ...(await Promise.all(Array.from({ length: Math.min(20, count - i) }, () => createMember({ genres })))),
    );
  }
  return members;
}

export async function cookieFor(user: { id: string; tokenVersion: number }) {
  return `${SESSION_COOKIE}=${await signSession(user)}`;
}

export function request(method: string, path: string, options: { body?: unknown; cookie?: string; origin?: string | null; ip?: string } = {}) {
  const headers = new Headers({ host: 'localhost:3000' });
  if (options.origin !== null) headers.set('origin', options.origin ?? 'http://localhost:3000');
  if (options.cookie) headers.set('cookie', options.cookie);
  if (options.ip) headers.set('x-forwarded-for', options.ip);
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

export const params = (values: Record<string, string>) => ({ params: Promise.resolve(values) });
