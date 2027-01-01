import { z } from 'zod';
import { db } from '../db';
import { badRequest } from '../errors';
import { assignLateJoiner, withCycleLock } from './cycles';

export const preferenceSchema = z.object({
  genreIds: z.array(z.uuid()).min(1, 'Choose at least one genre.').max(20),
  readingFrequency: z.enum(['casual', 'moderate', 'heavy'], { message: 'Choose how much you read.' }),
  format: z.enum(['digital', 'physical'], { message: 'Choose a format.' }),
  favourites: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
});

/** Saves preferences. While a cycle runs, a member without a book is assigned one straight away. */
export async function savePreferences(userId: string, input: z.infer<typeof preferenceSchema>) {
  await withCycleLock(async (tx) => {
    const genres = await tx.genre.findMany({ where: { id: { in: input.genreIds } }, select: { id: true } });
    if (genres.length !== new Set(input.genreIds).size) throw badRequest('Choose genres from the list.');
    const values = {
      readingFrequency: input.readingFrequency,
      format: input.format,
      favourites: input.favourites || null,
      completedAt: new Date(),
    };
    await tx.preference.upsert({
      where: { userId },
      create: { userId, ...values, genres: { connect: genres } },
      update: { ...values, genres: { set: genres } },
    });
    await assignLateJoiner(tx, userId);
  });
}

export function getPreferences(userId: string) {
  return db().preference.findUnique({
    where: { userId },
    select: {
      readingFrequency: true,
      format: true,
      favourites: true,
      completedAt: true,
      genres: { select: { id: true, name: true } },
    },
  });
}

export const listGenres = () =>
  db().genre.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true } });

/** Covers members who have preferences but no book, for example after a suspension is lifted. */
export async function ensureAssigned(userId: string): Promise<void> {
  const cycle = await db().cycle.findFirst({ where: { status: 'active', clubId: null }, select: { id: true } });
  if (!cycle) return;
  const has = await db().assignment.findUnique({
    where: { userId_cycleId: { userId, cycleId: cycle.id } },
    select: { id: true },
  });
  if (!has) await withCycleLock((tx) => assignLateJoiner(tx, userId));
}

/** Turns taking part in the general club on or off. A book already given is kept. */
export async function setGeneralClub(userId: string, takePart: boolean) {
  await withCycleLock(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { inGeneralClub: takePart } });
    if (takePart) await assignLateJoiner(tx, userId);
  });
}
