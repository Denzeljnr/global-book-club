import { z } from 'zod';
import { parseDocument } from 'htmlparser2';
import { db, type Tx } from '../db';
import { badRequest } from '../errors';
import * as storage from '../adapters/storage';
import { pdfPages } from '../books/pdf';
import { escapeHtml } from '../books/sanitise';
import { logError } from '../log';
import type { SessionUser } from '../auth/session';
import { requireBookAccess, requireGroup } from './access';
import { collapse, QUOTE_MAX, squash, type Quote } from '@/lib/passage';

type Viewer = Pick<SessionUser, 'id' | 'role'>;

export const quoteSchema = z.object({
  text: z.string().trim().min(1).max(QUOTE_MAX * 2),
  /** The chapter (EPUB and TXT) or page (PDF) it was selected in. */
  chapter: z.number().int().min(0).max(5000).optional(),
  page: z.number().int().min(1).max(100_000).optional(),
  /** Where in it the selection began, to tell repeated words apart. */
  start: z.number().int().min(0).default(0),
});

const BLOCKS = new Set(['p', 'div', 'br', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'dt', 'dd', 'hr', 'table', 'ul', 'ol']);

type Node = { type: string; data?: string; name?: string; children?: Node[] };

/** A chapter's words as plain text, with a break after each block. */
export function plainText(html: string): string {
  let out = '';
  const visit = (node: Node) => {
    if (node.type === 'text') out += node.data;
    node.children?.forEach(visit);
    if (node.name && BLOCKS.has(node.name)) out += '\n';
  };
  visit(parseDocument(html) as unknown as Node);
  return out;
}

/** Finds the quote in a text, taking the occurrence nearest to where it was. */
export function locate(text: string, quote: string, near: number) {
  const book = squash(text);
  const wanted = squash(quote);
  if (!wanted) return null;
  let best = -1;
  for (let at = book.indexOf(wanted); at >= 0; at = book.indexOf(wanted, at + 1)) {
    if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at;
  }
  if (best < 0) return null;
  // Take the book's own wording, including its spacing.
  let seen = 0;
  let from = -1;
  let to = 0;
  for (let i = 0; i < text.length && seen < best + wanted.length; i++) {
    if (/\s/.test(text[i]!)) continue;
    if (seen === best) from = i;
    seen += 1;
    to = i + 1;
  }
  return { start: best, length: wanted.length, fraction: best / book.length, text: collapse(text.slice(from, to)) };
}

/** PDFs get their page texts the first time they are needed. */
async function ensurePdfPages(bookId: string): Promise<void> {
  if (await db().bookChapter.findFirst({ where: { bookId }, select: { id: true } })) return;
  const file = await db().bookFile.findUnique({ where: { bookId }, select: { bytes: true, storagePath: true } });
  const bytes = file?.storagePath ? await storage.getObject(file.storagePath) : file?.bytes;
  if (!bytes) return;
  const pages = await pdfPages(bytes);
  await db().bookChapter.createMany({
    data: pages.map((text, order) => ({ bookId, order, title: `Page ${order + 1}`, html: `<p>${escapeHtml(text)}</p>` })),
    skipDuplicates: true,
  });
}

/** Checks a quote against the book the group is reading, and returns what to store. */
export async function resolveQuote(viewer: Viewer, groupId: string, input: z.infer<typeof quoteSchema>) {
  const { bookId } = await requireGroup(viewer, groupId);
  await requireBookAccess(viewer, bookId);
  const file = await db().bookFile.findUnique({ where: { bookId }, select: { fileType: true } });
  const missing = () => badRequest('Those words could not be found in the book. Select the passage again.');
  if (!file) throw missing();
  const pdf = file.fileType === 'pdf';
  if (pdf) {
    await ensurePdfPages(bookId).catch((error) => {
      logError('pdf text', error);
      throw badRequest('This PDF does not allow its text to be quoted.');
    });
  }
  const order = pdf ? input.page! - 1 : input.chapter!;
  if (!Number.isInteger(order)) throw missing();
  const chapter = await db().bookChapter.findUnique({
    where: { bookId_order: { bookId, order } },
    select: { title: true, html: true },
  });
  const found = chapter && locate(plainText(chapter.html), input.text, input.start);
  if (!found) throw missing();
  if (found.text.length > QUOTE_MAX) throw badRequest(`A quote can be up to ${QUOTE_MAX} characters.`);
  return {
    bookId,
    ...found,
    chapter: pdf ? null : order,
    chapterTitle: pdf ? null : chapter.title,
    page: pdf ? order + 1 : null,
  };
}

/** After a book's file is replaced: move each quote to where its words are now, or mark it missing. */
export async function relocateQuotes(bookId: string, tx: Tx = db()): Promise<void> {
  const quotes = await tx.messageQuote.findMany({ where: { bookId } });
  if (!quotes.length) return;
  const chapters = (
    await tx.bookChapter.findMany({ where: { bookId }, orderBy: { order: 'asc' }, select: { order: true, title: true, html: true } })
  ).map((c) => ({ ...c, text: plainText(c.html) }));
  const file = await tx.bookFile.findUnique({ where: { bookId }, select: { fileType: true } });
  const pdf = file?.fileType === 'pdf';
  for (const quote of quotes) {
    const was = quote.page !== null ? quote.page - 1 : quote.chapter!;
    // Where it was first, then everywhere else.
    const candidates = [...chapters.filter((c) => c.order === was), ...chapters.filter((c) => c.order !== was)];
    let moved = null;
    for (const chapter of candidates) {
      const found = locate(chapter.text, quote.text, chapter.order === was ? quote.start : 0);
      if (found) {
        moved = { found, chapter };
        break;
      }
    }
    await tx.messageQuote.update({
      where: { messageId: quote.messageId },
      data: moved
        ? {
            missing: false,
            start: moved.found.start,
            length: moved.found.length,
            fraction: moved.found.fraction,
            chapter: pdf ? null : moved.chapter.order,
            chapterTitle: pdf ? null : moved.chapter.title,
            page: pdf ? moved.chapter.order + 1 : null,
          }
        : { missing: true },
    });
  }
  // So that open chats pick up the change.
  await tx.message.updateMany({ where: { id: { in: quotes.map((q) => q.messageId) } }, data: { updatedAt: new Date() } });
}

export function toQuote(row: {
  bookId: string; text: string; chapter: number | null; chapterTitle: string | null; page: number | null;
  start: number; length: number; fraction: number; missing: boolean;
}): Quote {
  const { missing, bookId, text, chapter, chapterTitle, page, start, length, fraction } = row;
  return { bookId, text, chapter, chapterTitle, page, start, length, fraction, available: !missing };
}

/** The passages discussed in one chapter (or page) of the group's book, for marking in the reader. */
export async function listPassages(viewer: Viewer, groupId: string, at: { chapter?: number; page?: number }) {
  const { bookId } = await requireGroup(viewer, groupId);
  await requireBookAccess(viewer, bookId);
  const rows = await db().messageQuote.findMany({
    where: {
      bookId,
      missing: false,
      ...(at.page ? { page: at.page } : { chapter: at.chapter ?? 0 }),
      message: { groupId, deletedAt: null },
    },
    orderBy: { message: { createdAt: 'asc' } },
    take: 200,
    select: {
      start: true, length: true, fraction: true, chapter: true, page: true,
      message: { select: { id: true, content: true, isSpoiler: true, user: { select: { name: true } } } },
    },
  });
  return rows.map(({ message, ...passage }) => ({
    ...passage,
    messageId: message.id,
    author: message.user?.name ?? null,
    content: message.isSpoiler ? '' : message.content,
    isSpoiler: message.isSpoiler,
  }));
}

/** Where a message's quote leads, if this viewer may follow it into this book. */
export async function passageLink(viewer: Viewer, messageId: string, bookId: string) {
  const row = await db().messageQuote.findFirst({
    where: { messageId, bookId, message: { deletedAt: null } },
    include: { message: { select: { groupId: true } } },
  });
  if (!row) return null;
  const allowed = await requireGroup(viewer, row.message.groupId).then(() => true, () => false);
  if (!allowed) return null;
  return { groupId: row.message.groupId, quote: row.missing ? null : toQuote(row) };
}
