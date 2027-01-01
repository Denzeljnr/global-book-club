// A club's reads: one book for everyone, between two dates. Also the Host's own uploads.
import { z } from 'zod';
import { db, type Tx } from '../db';
import { AppError, badRequest, conflict, notFound } from '../errors';
import { realtime } from '../adapters/realtime';
import { requireHost } from './access';
import { withCycleLock } from './cycles';
import { attachFile, finishUploadFor, saveCover, startUpload, restoreDesign } from './books';
import { prepareCover } from '../books/cover';
import { MAX_COVER_BYTES } from '../books/limits';
import { limitsFor } from '@/lib/clubs';

const day = z.iso.date('Choose a date.');
export const readSchema = z.object({ bookId: z.uuid('Choose a book.'), startsOn: day, endsOn: day });

/** Books a Host may choose: the starter library and the club's own. */
export const choosableBooks = (clubId: string) =>
  db().book.findMany({
    where: {
      isActive: true, hiddenAt: null, removedAt: null,
      OR: [{ clubId }, { clubId: null, slug: { not: null } }],
    },
    orderBy: { title: 'asc' },
    select: { id: true, title: true, author: true, clubId: true },
  });

/** Gives the club's current book to members who do not have it yet (one member, or everyone). */
export async function assignClubRead(tx: Tx, clubId: string, userId?: string, now = new Date()) {
  const cycle = await tx.cycle.findFirst({
    where: { clubId, status: 'active', startsAt: { lte: now } },
    select: { id: true, groups: { select: { id: true, bookId: true }, take: 1 } },
  });
  const group = cycle?.groups[0];
  if (!cycle || !group) return;
  const waiting = await tx.clubMember.findMany({
    where: {
      clubId, status: 'active', userId,
      user: { suspendedAt: null, assignments: { none: { cycleId: cycle.id } } },
    },
    select: { userId: true },
  });
  if (!waiting.length) return;
  await tx.assignment.createMany({
    data: waiting.map((m) => ({ userId: m.userId, cycleId: cycle.id, bookId: group.bookId, groupId: group.id })),
    skipDuplicates: true,
  });
}

export async function startRead(userId: string, clubId: string, input: z.infer<typeof readSchema>, now = new Date()) {
  const club = await requireHost(userId, clubId);
  if (club.status !== 'active') throw conflict('New reads cannot start while the club is not active.');
  const today = now.toISOString().slice(0, 10);
  if (input.startsOn < today) throw badRequest('The start date cannot be in the past.');
  if (input.endsOn <= input.startsOn) throw badRequest('The end date must be after the start date.');
  const startsAt = input.startsOn === today ? now : new Date(`${input.startsOn}T00:00:00Z`);
  const endsAt = new Date(`${input.endsOn}T23:59:59Z`);
  if (endsAt.getTime() - startsAt.getTime() > 366 * 86_400_000) throw badRequest('A read can last up to a year.');
  await withCycleLock(async (tx) => {
    if (await tx.cycle.findFirst({ where: { clubId, status: 'active' }, select: { id: true } })) {
      throw conflict('This club already has a read. End it first.');
    }
    const book = await tx.book.findFirst({
      where: {
        id: input.bookId, isActive: true, hiddenAt: null, removedAt: null,
        OR: [{ clubId }, { clubId: null, slug: { not: null } }],
      },
      select: { id: true, title: true },
    });
    if (!book) throw notFound('That book');
    const cycle = await tx.cycle.create({ data: { clubId, label: club.name, startsAt, endsAt } });
    await tx.group.create({ data: { cycleId: cycle.id, bookId: book.id, name: `${club.name}: ${book.title}`.slice(0, 200) } });
    await assignClubRead(tx, clubId, undefined, now);
  });
}

async function archive(tx: Tx, cycleId: string, now: Date) {
  await tx.cycle.update({ where: { id: cycleId }, data: { status: 'archived' } });
  await tx.group.updateMany({ where: { cycleId }, data: { archivedAt: now } });
  return tx.group.findMany({ where: { cycleId }, select: { id: true } });
}

const announce = (groups: { id: string }[]) =>
  Promise.all(groups.map((g) => realtime().publish(g.id, { type: 'group.archived' })));

export async function endRead(userId: string, clubId: string, now = new Date()) {
  await requireHost(userId, clubId);
  const closed = await withCycleLock(async (tx) => {
    const cycle = await tx.cycle.findFirst({ where: { clubId, status: 'active' }, select: { id: true } });
    if (!cycle) throw conflict('There is no read to end.');
    return archive(tx, cycle.id, now);
  });
  await announce(closed);
}

/**
 * Ends club reads that are over and hands out books for reads that have reached their start date.
 * Run by the daily job and when someone visits; safe to repeat.
 */
export async function ensureClubReads(now = new Date(), clubIds?: string[]) {
  const where = { status: 'active', clubId: clubIds ? { in: clubIds } : { not: null } } as const;
  const due = await db().cycle.findMany({
    where: {
      ...where,
      OR: [
        { endsAt: { lte: now } },
        // Started, but someone is still without the book.
        { startsAt: { lte: now } },
      ],
    },
    select: { id: true, clubId: true, endsAt: true },
  });
  for (const cycle of due) {
    // Look before taking the lock: most visits find nothing to do.
    const missing =
      cycle.endsAt > now &&
      (await db().clubMember.findFirst({
        where: { clubId: cycle.clubId!, status: 'active', user: { suspendedAt: null, assignments: { none: { cycleId: cycle.id } } } },
        select: { userId: true },
      }));
    if (cycle.endsAt > now && !missing) continue;
    const closed = await withCycleLock(async (tx) => {
      const current = await tx.cycle.findFirst({ where: { id: cycle.id, status: 'active' }, select: { id: true } });
      if (!current) return [];
      if (cycle.endsAt <= now) return archive(tx, cycle.id, now);
      await assignClubRead(tx, cycle.clubId!, undefined, now);
      return [];
    });
    await announce(closed);
  }
}

// ---- The Host's own books ----

/** What a club's uploads take up: book files and their cover pictures. */
export async function clubBytes(clubId: string) {
  const files = (await db().bookFile.aggregate({ where: { book: { clubId } }, _sum: { size: true } }))._sum.size ?? 0;
  const [covers] = await db().$queryRaw<{ size: number }[]>`
    SELECT COALESCE(SUM(octet_length(c."bytes")), 0)::int AS size
    FROM app."BookCover" c JOIN app."Book" b ON b."id" = c."bookId" WHERE b."clubId" = ${clubId}`;
  return files + covers!.size;
}

async function checkRoom(userId: string, clubId: string, size: number) {
  const club = await requireHost(userId, clubId);
  if (club.status !== 'active') throw conflict('Uploads are off while the club is not active.');
  const limits = limitsFor(club);
  const books = await db().book.count({ where: { clubId, removedAt: null } });
  if (limits.books !== null && books >= limits.books) {
    throw conflict(`This club can have ${limits.books} uploaded books for now.`);
  }
  if ((await clubBytes(clubId)) + size > limits.storageBytes) {
    throw new AppError(413, `This would go over the club's ${limits.storageMb} MB for uploads.`, 'over_limit');
  }
  return limits;
}

export async function startClubUpload(userId: string, clubId: string, filename: string, size: number) {
  await checkRoom(userId, clubId, size);
  return startUpload(userId, filename, size, '/api/uploads');
}

export const clubBookSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title.').max(200),
  author: z.string().trim().min(1, 'Enter an author.').max(200),
  genreId: z.uuid('Choose a genre.'),
  description: z.string().trim().min(1, 'Enter a description.').max(3000),
});

export async function finishClubUpload(userId: string, clubId: string, uploadId: string, input: z.infer<typeof clubBookSchema>) {
  await requireHost(userId, clubId);
  return finishUploadFor(userId, uploadId, async (bytes, filename) => {
    const { storageBytes } = await checkRoom(userId, clubId, bytes.length);
    const book = await db().book.create({
      data: {
        ...input,
        clubId,
        rightsBasis: 'licensed',
        rightsNote: 'The Host confirmed the right to share this file.',
        uploadedById: userId,
        rightsConfirmedAt: new Date(),
      },
      select: { id: true },
    });
    try {
      await attachFile(book.id, bytes, filename);
      // Two uploads finishing together could both have fitted beforehand.
      if ((await clubBytes(clubId)) > storageBytes) {
        throw new AppError(413, "This would go over the club's space for uploads.", 'over_limit');
      }
    } catch (error) {
      await removeUnusedBook(book.id);
      throw error;
    }
    return { bookId: book.id };
  });
}

async function removeUnusedBook(bookId: string) {
  const file = await db().bookFile.findUnique({ where: { bookId }, select: { storagePath: true } });
  await db().book.delete({ where: { id: bookId } });
  if (file?.storagePath) {
    const { removeObjects } = await import('../adapters/storage');
    await removeObjects([file.storagePath]);
  }
}

/** Deletes a club book nobody has been given; one that has been read is only withdrawn. */
export async function removeClubBook(userId: string, clubId: string, bookId: string) {
  await requireHost(userId, clubId);
  const book = await db().book.findFirst({
    where: { id: bookId, clubId },
    select: { _count: { select: { groups: true } } },
  });
  if (!book) throw notFound('That book');
  if (book._count.groups) await db().book.update({ where: { id: bookId }, data: { isActive: false } });
  else await removeUnusedBook(bookId);
}

/** One of this club's own books, for its Host. */
export async function hostBook(userId: string, clubId: string, bookId: string) {
  await requireHost(userId, clubId);
  const book = await db().book.findFirst({
    where: { id: bookId, clubId, removedAt: null },
    select: { id: true, title: true, author: true, genreId: true, description: true, coverImage: true },
  });
  if (!book) throw notFound('That book');
  return book;
}

async function editableBook(userId: string, clubId: string, bookId: string) {
  const club = await requireHost(userId, clubId);
  if (club.status !== 'active') throw conflict('Books cannot be changed while the club is not active.');
  await hostBook(userId, clubId, bookId);
  return club;
}

export async function editClubBook(userId: string, clubId: string, bookId: string, input: z.infer<typeof clubBookSchema>) {
  await editableBook(userId, clubId, bookId);
  const { title, author, genreId, description } = input;
  await db().book.update({ where: { id: bookId }, data: { title, author, genreId, description }, select: { id: true } });
}

export async function startClubCoverUpload(userId: string, clubId: string, bookId: string, filename: string, size: number) {
  await editableBook(userId, clubId, bookId);
  if (size > MAX_COVER_BYTES) throw new AppError(413, 'Cover pictures can be at most 5 MB.');
  return startUpload(userId, filename, size, '/api/uploads');
}

export async function finishClubCover(userId: string, clubId: string, bookId: string, uploadId: string) {
  const club = await editableBook(userId, clubId, bookId);
  await finishUploadFor(
    userId,
    uploadId,
    async (bytes) => {
      const cover = await prepareCover(bytes);
      const old = (await db().bookCover.findUnique({ where: { bookId }, select: { bytes: true } }))?.bytes.length ?? 0;
      if ((await clubBytes(clubId)) - old + cover.bytes.length > limitsFor(club).storageBytes) {
        throw new AppError(413, `This would go over the club's ${limitsFor(club).storageMb} MB for uploads.`, 'over_limit');
      }
      await saveCover(bookId, cover);
    },
    MAX_COVER_BYTES,
  );
}

export async function resetClubCover(userId: string, clubId: string, bookId: string) {
  await editableBook(userId, clubId, bookId);
  await restoreDesign(bookId);
}
