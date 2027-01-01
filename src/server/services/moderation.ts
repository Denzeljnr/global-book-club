// Reports about books, and what the owner does about them.
import { createHash } from 'node:crypto';
import { db } from '../db';
import { notFound } from '../errors';
import * as storage from '../adapters/storage';
import { MIME } from '../books/mime';
import { requireBookAccess } from './access';
import { audit } from './audit';
import { rateLimit } from './rate-limit';
import { safeFilename, type BookDownload } from './reading';
import type { SessionUser } from '../auth/session';

/** Reports from this many different members hide a book until the owner has looked. */
export const HIDE_AFTER = 2;

export const fileHash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export async function reportBook(user: Pick<SessionUser, 'id' | 'role'>, bookId: string, reason: string) {
  await requireBookAccess(user, bookId);
  await rateLimit(`report:${user.id}`, 20, 3600);
  await db().bookReport.upsert({
    where: { bookId_reporterId: { bookId, reporterId: user.id } },
    create: { bookId, reporterId: user.id, reason },
    // A report the owner has dismissed stays dismissed, so it cannot be used to hide the book again.
    update: { reason },
  });
  if ((await db().bookReport.count({ where: { bookId, status: 'open' } })) >= HIDE_AFTER) {
    await db().book.updateMany({ where: { id: bookId, hiddenAt: null }, data: { hiddenAt: new Date() } });
  }
}

export function listBookReports(ids?: string[]) {
  return db().bookReport.findMany({
    where: ids ? { id: { in: ids } } : { status: 'open' },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, reason: true, createdAt: true, status: true,
      reporter: { select: { name: true } },
      book: { select: { id: true, title: true, author: true, coverImage: true, hiddenAt: true, club: { select: { name: true } } } },
    },
  });
}

export async function dismissBookReports(adminId: string, bookId: string) {
  const changed = await db().bookReport.updateMany({ where: { bookId, status: 'open' }, data: { status: 'dismissed' } });
  const shown = await db().book.updateMany({ where: { id: bookId, removedAt: null }, data: { hiddenAt: null } });
  if (!changed.count && !shown.count) throw notFound('That report');
  await audit(adminId, 'book.report.dismiss', bookId);
}

const readFile = async (bookId: string) => {
  const file = await db().bookFile.findUnique({
    where: { bookId },
    select: { fileType: true, bytes: true, storagePath: true, sha256: true },
  });
  return file;
};

/** Takes a book down for breaking the rules and blocks that exact file from coming back. */
export async function removeBookForViolation(adminId: string, bookId: string) {
  const book = await db().book.findUnique({ where: { id: bookId }, select: { clubId: true, removedAt: true } });
  if (!book || book.removedAt) throw notFound('That book');
  const file = await readFile(bookId);
  // Files added before hashes were kept are hashed now, before they are deleted.
  let hash = file?.sha256 ?? null;
  if (file && !hash) {
    const bytes = file.storagePath ? await storage.getObject(file.storagePath) : file.bytes;
    if (!bytes) throw new Error('The file could not be read, so it was not removed.');
    hash = fileHash(bytes);
  }
  const now = new Date();
  await db().$transaction(async (tx) => {
    if (hash) await tx.blockedFile.upsert({ where: { sha256: hash }, create: { sha256: hash }, update: {} });
    await tx.bookFile.deleteMany({ where: { bookId } });
    await tx.bookChapter.deleteMany({ where: { bookId } });
    await tx.bookCover.deleteMany({ where: { bookId } });
    await tx.messageQuote.updateMany({ where: { bookId }, data: { missing: true } });
    await tx.book.update({ where: { id: bookId }, data: { removedAt: now, hiddenAt: now, isActive: false, coverImage: null, coverColour: null } });
    await tx.bookReport.updateMany({ where: { bookId, status: 'open' }, data: { status: 'upheld' } });
    if (book.clubId) await tx.club.update({ where: { id: book.clubId }, data: { strikeAt: now } });
    await audit(adminId, 'book.remove_violation', bookId, tx);
  });
  if (file?.storagePath) await storage.removeObjects([file.storagePath]);
}

/** The owner's way into a club's upload, for moderation only. Each opening is logged. */
export async function openForModeration(adminId: string, bookId: string): Promise<BookDownload> {
  const book = await db().book.findUnique({ where: { id: bookId }, select: { title: true, clubId: true } });
  const file = book?.clubId ? await readFile(bookId) : null;
  if (!book || !file) throw notFound('That file');
  await audit(adminId, 'book.moderate_open', bookId);
  const filename = safeFilename(book.title, file.fileType);
  if (file.storagePath) return { url: await storage.signedDownload(file.storagePath, filename) };
  return { bytes: file.bytes!, contentType: MIME[file.fileType], filename };
}

/** The owner's look at a club book's cover, to check a report. Logged like opening the file. */
export async function openCoverForModeration(adminId: string, bookId: string) {
  const cover = await db().bookCover.findFirst({
    where: { bookId, book: { clubId: { not: null } } },
    select: { contentType: true, bytes: true },
  });
  if (!cover) throw notFound('That cover');
  await audit(adminId, 'book.moderate_cover', bookId);
  return cover;
}
