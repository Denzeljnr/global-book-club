import { z } from 'zod';
import { db, isUniqueViolation } from '../db';
import { AppError, badRequest, conflict, notFound } from '../errors';
import { createHash } from 'node:crypto';
import * as storage from '../adapters/storage';
import { env } from '../env';
import { processBookFile } from '../books/process';
import { pdfPages } from '../books/pdf';
import { escapeHtml } from '../books/sanitise';
import { relocateQuotes } from './passages';
import { logError } from '../log';
import { detectImageType } from '../books/detect';
import { MAX_COVER_BYTES, MAX_FILE_BYTES } from '../books/limits';
import { audit } from './audit';
import { MIME } from '../books/mime';

/** Supabase's free storage, which uploads must not fill. */
const CAPACITY_BYTES = 1024 * 1024 * 1024;

export async function storageUse(extra = 0) {
  const used = (await db().bookFile.aggregate({ _sum: { size: true } }))._sum.size ?? 0;
  const share = (used + extra) / CAPACITY_BYTES;
  return { used, percent: Math.round(share * 100), warn: share >= 0.8, full: share >= 0.9 };
}

/** The admin's book screens cover the general library only. */
async function requireGeneralBook(bookId: string) {
  const book = await db().book.findFirst({ where: { id: bookId, clubId: null }, select: { id: true } });
  if (!book) throw notFound('That book');
}

const httpsUrl = z.url({ protocol: /^https$/, message: 'Use a full https:// address.' }).max(500);

export const bookSchema = z
  .object({
    title: z.string().trim().min(1, 'Enter a title.').max(200),
    author: z.string().trim().min(1, 'Enter an author.').max(200),
    genreId: z.uuid('Choose a genre.'),
    description: z.string().trim().min(1, 'Enter a description.').max(3000),
    coverUrl: z.union([httpsUrl, z.literal('')]).optional(),
    externalUrl: z.union([httpsUrl, z.literal('')]).optional(),
    readInApp: z.boolean(),
    allowDownload: z.boolean(),
    rightsBasis: z.enum(['public_domain', 'licensed', 'own_work', 'no_file']),
    rightsNote: z.string().trim().max(1000).optional(),
    rightsConfirmed: z.boolean().default(false),
  });

export type BookInput = z.infer<typeof bookSchema>;

const needsConfirmation = () =>
  badRequest('Confirm that you have the right to share this file before members can read or download it.');

function toData(input: BookInput) {
  const { coverUrl, externalUrl, rightsNote, title, author, genreId, description, readInApp, allowDownload, rightsBasis } = input;
  const rest = { title, author, genreId, description, readInApp, allowDownload, rightsBasis };
  return {
    ...rest,
    externalUrl: externalUrl || null,
    rightsNote: rightsNote || null,
    ...(coverUrl ? { coverImage: coverUrl } : {}),
  };
}

export async function createBook(adminId: string, input: BookInput) {
  if (input.rightsBasis !== 'no_file' && !input.rightsConfirmed) throw needsConfirmation();
  const book = await db().book.create({ data: toData(input), select: { id: true } });
  await audit(adminId, 'book.create', book.id);
  return book;
}

export async function updateBook(adminId: string, bookId: string, input: BookInput) {
  const before = await db().book.findFirst({ where: { id: bookId, clubId: null }, select: { rightsBasis: true, coverImage: true } });
  if (!before) throw notFound('That book');
  if (input.rightsBasis !== 'no_file' && input.rightsBasis !== before.rightsBasis && !input.rightsConfirmed) {
    throw needsConfirmation();
  }
  // Clearing the address field removes a cover that came from an address.
  const removeCover = input.coverUrl === '' && before.coverImage?.startsWith('https://');
  const data = { ...toData(input), ...(removeCover ? { coverImage: null } : {}) };
  await db().book.update({ where: { id: bookId }, data, select: { id: true } });
  await audit(adminId, 'book.update', bookId);
}

export async function setBookActive(adminId: string, bookId: string, isActive: boolean) {
  const result = await db().book.updateMany({ where: { id: bookId, clubId: null, removedAt: null }, data: { isActive } });
  if (!result.count) throw notFound('That book');
  await audit(adminId, isActive ? 'book.activate' : 'book.deactivate', bookId);
}

export async function deleteBook(adminId: string, bookId: string) {
  await requireGeneralBook(bookId);
  const assigned = await db().assignment.count({ where: { bookId } });
  if (assigned || (await db().group.count({ where: { bookId } }))) {
    throw conflict('Members have been assigned this book, so it can only be deactivated.');
  }
  const file = await db().bookFile.findUnique({ where: { bookId }, select: { storagePath: true } });
  const result = await db().book.deleteMany({ where: { id: bookId } });
  if (!result.count) throw notFound('That book');
  if (file?.storagePath) await storage.removeObjects([file.storagePath]);
  await audit(adminId, 'book.delete', bookId);
}

/** Validates the content, extracts chapters and stores the untouched original. */
export async function attachFile(bookId: string, bytes: Uint8Array, filename: string) {
  const book = await db().book.findUnique({ where: { id: bookId }, select: { rightsBasis: true } });
  if (!book) throw notFound('That book');
  if (book.rightsBasis === 'no_file') throw badRequest('Choose a rights basis for this book before adding a file.');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (await db().blockedFile.findUnique({ where: { sha256 } })) {
    throw badRequest('This file was removed by the site owner and cannot be uploaded.');
  }
  const { fileType, chapters } = await processBookFile(bytes, filename);
  const previous = await db().bookFile.findUnique({ where: { bookId }, select: { storagePath: true } });
  // A PDF's page texts are only needed if passages have been quoted from this book.
  if (fileType === 'pdf' && (await db().messageQuote.count({ where: { bookId } }))) {
    const pages = await pdfPages(bytes).catch((error) => {
      logError('pdf text', error);
      return [];
    });
    chapters.push(...pages.map((text, i) => ({ title: `Page ${i + 1}`, html: `<p>${escapeHtml(text)}</p>` })));
  }
  // A new path each time, so the old file stays intact until the database points at the new one.
  const storagePath = storage.usesStorage() ? storage.bookPath(bookId, fileType) : null;
  if (storagePath) await storage.putObject(storagePath, bytes, MIME[fileType]);
  const data = {
    fileType,
    filename: filename.slice(-200),
    size: bytes.length,
    storagePath,
    sha256,
    bytes: storagePath ? null : new Uint8Array(bytes),
  };
  try {
    await db().$transaction(
      async (tx) => {
        await tx.bookFile.upsert({ where: { bookId }, create: { bookId, ...data }, update: data, select: { id: true } });
        await tx.bookChapter.deleteMany({ where: { bookId } });
        await tx.bookChapter.createMany({ data: chapters.map((c, order) => ({ bookId, order, ...c })) });
        // Saved positions point into the old file.
        await tx.readingProgress.deleteMany({ where: { bookId } });
        await relocateQuotes(bookId, tx as never);
      },
      { timeout: 60_000 },
    );
  } catch (error) {
    if (storagePath) await storage.removeObjects([storagePath]);
    throw error;
  }
  if (previous?.storagePath) await storage.removeObjects([previous.storagePath]);
  return { fileType, chapters: chapters.length };
}

export const uploadStartSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  size: z.number().int().positive().max(MAX_FILE_BYTES, 'Files can be at most 15 MB.'),
  rightsConfirmed: z.literal(true, { message: 'Confirm that you have the right to share this file.' }),
});

/**
 * Says where the browser should PUT the file. With Supabase that is a signed Storage address,
 * because Vercel refuses request bodies over 4.5 MB.
 */
export async function startUpload(adminId: string, filename: string, size: number, localBase = '/api/admin/uploads') {
  if ((await storageUse(size)).full) {
    throw new AppError(413, 'The site is nearly out of storage, so uploads are stopped for now.', 'storage_full');
  }
  const stale = await db().upload.findMany({
    where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } },
    select: { id: true },
  });
  await storage.removeObjects(stale.map((u) => storage.incomingPath(u.id)));
  await db().upload.deleteMany({ where: { id: { in: stale.map((u) => u.id) } } });

  const { id } = await db().upload.create({ data: { adminId, filename, size }, select: { id: true } });
  const headers: Record<string, string> = { 'content-type': 'application/octet-stream' };
  if (!storage.usesStorage()) return { uploadId: id, url: `${localBase}/${id}/content`, headers };
  const key = env().SUPABASE_PUBLISHABLE_KEY;
  if (key) headers.apikey = key;
  return { uploadId: id, url: await storage.signedUpload(storage.incomingPath(id)), headers };
}

/** Used only without Supabase Storage. */
export async function receiveUpload(adminId: string, uploadId: string, bytes: Uint8Array) {
  const upload = await db().upload.findFirst({ where: { id: uploadId, adminId }, select: { size: true } });
  if (!upload || storage.usesStorage()) throw notFound('That upload');
  if (bytes.length !== upload.size) throw badRequest('The upload was incomplete. Try again.');
  await db().upload.update({ where: { id: uploadId }, data: { bytes: new Uint8Array(bytes) }, select: { id: true } });
}

/** Fetches a person's own upload, hands it to `handle`, and clears it away afterwards. */
export async function finishUploadFor<T>(userId: string, uploadId: string, handle: (bytes: Uint8Array, filename: string) => Promise<T>) {
  const upload = await db().upload.findFirst({
    where: { id: uploadId, adminId: userId },
    select: { filename: true, size: true, bytes: true },
  });
  if (!upload) throw notFound('That upload');
  const incoming = storage.incomingPath(uploadId);
  try {
    const bytes = storage.usesStorage() ? await storage.getObject(incoming) : upload.bytes;
    if (!bytes || bytes.length !== upload.size) throw badRequest('The upload was incomplete. Try again.');
    return await handle(bytes, upload.filename);
  } finally {
    await storage.removeObjects([incoming]);
    await db().upload.deleteMany({ where: { id: uploadId } });
  }
}

/** Checks the uploaded file and, if it is acceptable, makes it the book's file. */
export async function finishUpload(adminId: string, uploadId: string, bookId: string) {
  await requireGeneralBook(bookId);
  return finishUploadFor(adminId, uploadId, async (bytes, filename) => {
    const result = await attachFile(bookId, bytes, filename);
    await audit(adminId, 'book.file', bookId);
    return result;
  });
}

export async function setCover(adminId: string, bookId: string, bytes: Uint8Array) {
  await requireGeneralBook(bookId);
  if (bytes.length > MAX_COVER_BYTES) throw badRequest('Cover images can be at most 1 MB.');
  const contentType = detectImageType(bytes);
  if (!contentType) throw badRequest('Use a PNG, JPEG or WebP image.');
  const data = { contentType, bytes: new Uint8Array(bytes) };
  try {
    await db().$transaction([
      db().bookCover.upsert({ where: { bookId }, create: { bookId, ...data }, update: data, select: { id: true } }),
      db().book.update({
        where: { id: bookId },
        data: { coverImage: `/api/covers/${bookId}?v=${Date.now()}` },
        select: { id: true },
      }),
    ]);
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('Try that again.');
    throw error;
  }
  await audit(adminId, 'book.cover', bookId);
}

export const getCover = (bookId: string) =>
  db().bookCover.findFirst({ where: { bookId, book: { clubId: null } }, select: { contentType: true, bytes: true } });

export async function listBooksForAdmin() {
  const [books, ratings] = await Promise.all([
    db().book.findMany({
      where: { clubId: null },
      orderBy: { title: 'asc' },
      select: {
        id: true, title: true, author: true, coverImage: true, isActive: true, rightsBasis: true,
        genre: { select: { name: true } },
        file: { select: { fileType: true, size: true } },
        _count: { select: { assignments: true } },
      },
    }),
    db().rating.groupBy({ by: ['bookId'], _avg: { stars: true }, _count: true }),
  ]);
  const byBook = new Map(ratings.map((r) => [r.bookId, { average: r._avg.stars!, count: r._count }]));
  return books.map((book) => ({ ...book, rating: byBook.get(book.id) ?? null }));
}

export async function getBookForAdmin(bookId: string) {
  const book = await db().book.findFirst({
    where: { id: bookId, clubId: null },
    select: {
      id: true, title: true, author: true, genreId: true, description: true, coverImage: true, isActive: true,
      readInApp: true, allowDownload: true, externalUrl: true, rightsBasis: true, rightsNote: true,
      file: { select: { fileType: true, filename: true, size: true } },
      _count: { select: { assignments: true, chapters: true } },
    },
  });
  if (!book) throw notFound('That book');
  return book;
}
