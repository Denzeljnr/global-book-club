import { z } from 'zod';
import { db, isUniqueViolation } from '../db';
import { badRequest, conflict, notFound } from '../errors';
import { storage } from '../adapters/storage';
import { processBookFile } from '../books/process';
import { detectImageType } from '../books/detect';
import { MAX_COVER_BYTES, MAX_FILE_BYTES, UPLOAD_PART_BYTES } from '../books/limits';
import { audit } from './audit';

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
  const before = await db().book.findUnique({ where: { id: bookId }, select: { rightsBasis: true, coverImage: true } });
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
  const result = await db().book.updateMany({ where: { id: bookId }, data: { isActive } });
  if (!result.count) throw notFound('That book');
  await audit(adminId, isActive ? 'book.activate' : 'book.deactivate', bookId);
}

export async function deleteBook(adminId: string, bookId: string) {
  const assigned = await db().assignment.count({ where: { bookId } });
  if (assigned || (await db().group.count({ where: { bookId } }))) {
    throw conflict('Members have been assigned this book, so it can only be deactivated.');
  }
  const result = await db().book.deleteMany({ where: { id: bookId } });
  if (!result.count) throw notFound('That book');
  await audit(adminId, 'book.delete', bookId);
}

/** Validates the content, extracts chapters and stores the untouched original. */
export async function attachFile(bookId: string, bytes: Uint8Array, filename: string) {
  const book = await db().book.findUnique({ where: { id: bookId }, select: { rightsBasis: true } });
  if (!book) throw notFound('That book');
  if (book.rightsBasis === 'no_file') throw badRequest('Choose a rights basis for this book before adding a file.');
  const { fileType, chapters } = await processBookFile(bytes, filename);
  await db().$transaction(
    async (tx) => {
      await storage.put(bookId, { fileType, filename: filename.slice(-200), bytes }, tx as never);
      await tx.bookChapter.deleteMany({ where: { bookId } });
      await tx.bookChapter.createMany({ data: chapters.map((c, order) => ({ bookId, order, ...c })) });
      // Saved positions point into the old file.
      await tx.readingProgress.deleteMany({ where: { bookId } });
    },
    { timeout: 60_000 },
  );
  return { fileType, chapters: chapters.length };
}

export const uploadStartSchema = z.object({
  filename: z.string().trim().min(1).max(200),
  size: z.number().int().positive().max(MAX_FILE_BYTES, 'Files can be at most 15 MB.'),
  rightsConfirmed: z.literal(true, { message: 'Confirm that you have the right to share this file.' }),
});

/** Large files arrive in parts because Vercel limits the size of one request. */
export async function startUpload(adminId: string, filename: string, size: number) {
  await db().upload.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 86_400_000) } } });
  const upload = await db().upload.create({ data: { adminId, filename, size }, select: { id: true } });
  return { uploadId: upload.id, partSize: UPLOAD_PART_BYTES };
}

export async function addUploadPart(adminId: string, uploadId: string, index: number, bytes: Uint8Array) {
  const upload = await db().upload.findFirst({ where: { id: uploadId, adminId }, select: { size: true } });
  if (!upload) throw notFound('That upload');
  if (index < 0 || index >= Math.ceil(upload.size / UPLOAD_PART_BYTES) || bytes.length > UPLOAD_PART_BYTES) {
    throw badRequest('That part of the file is not valid.');
  }
  const data = new Uint8Array(bytes);
  await db().uploadPart.upsert({
    where: { uploadId_index: { uploadId, index } },
    create: { uploadId, index, bytes: data },
    update: { bytes: data },
    select: { index: true },
  });
}

export async function finishUpload(adminId: string, uploadId: string, bookId: string) {
  const upload = await db().upload.findFirst({
    where: { id: uploadId, adminId },
    select: { filename: true, size: true, parts: { orderBy: { index: 'asc' }, select: { bytes: true } } },
  });
  if (!upload) throw notFound('That upload');
  try {
    const bytes = Buffer.concat(upload.parts.map((p) => p.bytes));
    if (bytes.length !== upload.size) throw badRequest('The upload was incomplete. Try again.');
    const result = await attachFile(bookId, bytes, upload.filename);
    await audit(adminId, 'book.file', bookId);
    return result;
  } finally {
    await db().upload.deleteMany({ where: { id: uploadId } });
  }
}

export async function setCover(adminId: string, bookId: string, bytes: Uint8Array) {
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
  db().bookCover.findUnique({ where: { bookId }, select: { contentType: true, bytes: true } });

export async function listBooksForAdmin() {
  const [books, ratings] = await Promise.all([
    db().book.findMany({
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
  const book = await db().book.findUnique({
    where: { id: bookId },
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
