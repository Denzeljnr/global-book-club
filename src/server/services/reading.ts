import { db } from '../db';
import { forbidden, notFound } from '../errors';
import * as storage from '../adapters/storage';
import { MIME } from '../books/mime';
import { sanitiseChapter } from '../books/sanitise';
import type { SessionUser } from '../auth/session';
import { requireBookAccess } from './access';

type Viewer = Pick<SessionUser, 'id' | 'role'>;

export function availability(book: {
  readInApp: boolean;
  allowDownload: boolean;
  rightsBasis: string;
  file: { fileType: 'epub' | 'pdf' | 'txt' } | null;
}) {
  const shareable = book.file !== null && book.rightsBasis !== 'no_file';
  return { canRead: shareable && book.readInApp, canDownload: shareable && book.allowDownload };
}

async function loadBook(user: Viewer, bookId: string) {
  await requireBookAccess(user, bookId);
  const book = await db().book.findUnique({
    where: { id: bookId },
    select: {
      id: true, title: true, author: true, readInApp: true, allowDownload: true, rightsBasis: true, externalUrl: true,
      file: { select: { fileType: true, filename: true, size: true } },
    },
  });
  if (!book) throw notFound('That book');
  return book;
}

export async function openReader(user: Viewer, bookId: string) {
  const book = await loadBook(user, bookId);
  if (!availability(book).canRead) throw forbidden('This book cannot be read in the app.');
  const [chapters, progress] = await Promise.all([
    db().bookChapter.findMany({ where: { bookId }, orderBy: { order: 'asc' }, select: { order: true, title: true } }),
    db().readingProgress.findUnique({
      where: { userId_bookId: { userId: user.id, bookId } },
      select: { position: true, percent: true },
    }),
  ]);
  return { book, fileType: book.file!.fileType, chapters, progress };
}

export async function getChapter(user: Viewer, bookId: string, order: number) {
  const book = await loadBook(user, bookId);
  if (!availability(book).canRead) throw forbidden('This book cannot be read in the app.');
  const chapter = await db().bookChapter.findUnique({
    where: { bookId_order: { bookId, order } },
    select: { order: true, title: true, html: true },
  });
  if (!chapter) throw notFound('That chapter');
  // Sanitised at upload too; doing it again here means safety never depends on how a row was written.
  return { ...chapter, html: sanitiseChapter(chapter.html) };
}

export function safeFilename(title: string, extension: string): string {
  const base = title.normalize('NFKD').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-').slice(0, 80);
  return `${base || 'book'}.${extension}`;
}

/** Either a signed address to send the browser to, or the bytes themselves (local development). */
export type BookDownload = { url: string } | { url?: undefined; bytes: Uint8Array; contentType: string; filename: string };

/** The original file, for downloading or for the PDF reader. Access is checked before anything is signed. */
export async function getBookFile(user: Viewer, bookId: string, purpose: 'download' | 'view'): Promise<BookDownload> {
  const book = await loadBook(user, bookId);
  const allowed = availability(book);
  if (purpose === 'download' ? !allowed.canDownload : !allowed.canRead || book.file?.fileType !== 'pdf') {
    throw forbidden(purpose === 'download' ? 'This book cannot be downloaded.' : 'This book cannot be read in the app.');
  }
  const file = await db().bookFile.findUnique({ where: { bookId }, select: { fileType: true, bytes: true, storagePath: true } });
  if (!file) throw notFound('That file');
  const filename = safeFilename(book.title, file.fileType);
  if (file.storagePath) {
    return { url: await storage.signedDownload(file.storagePath, purpose === 'download' ? filename : undefined) };
  }
  return { bytes: file.bytes!, contentType: MIME[file.fileType], filename };
}

export async function saveProgress(user: Viewer, bookId: string, position: string, percent: number) {
  await requireBookAccess(user, bookId);
  await db().readingProgress.upsert({
    where: { userId_bookId: { userId: user.id, bookId } },
    create: { userId: user.id, bookId, position, percent },
    update: { position, percent },
  });
}
