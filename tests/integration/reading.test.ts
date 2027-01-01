import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { parseEpub } from '@/server/books/epub';
import { attachFile, deleteBook, setCover } from '@/server/services/books';
import { startCycle } from '@/server/services/cycles';
import { GET as fileRoute } from '@/app/api/books/[bookId]/file/route';
import { GET as chapterRoute } from '@/app/api/books/[bookId]/chapters/[order]/route';
import { PUT as progressRoute } from '@/app/api/books/[bookId]/progress/route';
import { POST as createBookRoute } from '@/app/api/admin/books/route';
import { POST as startUploadRoute } from '@/app/api/admin/uploads/route';
import { PUT as contentRoute } from '@/app/api/admin/uploads/[uploadId]/content/route';
import { POST as finishRoute } from '@/app/api/admin/uploads/[uploadId]/finish/route';
import { openReader } from '@/server/services/reading';
import { seedBooks } from '@/server/seed';
import { createBooks, createMember, cookieFor, genreIds, params, request, resetDatabase } from '../helpers';
import { epub, pdf, zip } from '../fixtures';

beforeEach(resetDatabase);
afterAll(disconnectDb);

const seedEpub = () => readFile(path.resolve(import.meta.dirname, '../../seed/books/the-time-machine.epub'));

async function shareable(genre = 'mystery') {
  const [book] = await createBooks(genre, 1);
  return db().book.update({ where: { id: book!.id }, data: { rightsBasis: 'public_domain' } });
}

describe('accepted files', () => {
  it('reads a real Project Gutenberg EPUB into chapters and keeps its licence', async () => {
    const chapters = await parseEpub(await seedEpub());
    expect(chapters.length).toBeGreaterThan(5);
    expect(chapters.map((c) => c.html).join('')).toContain('Project Gutenberg');
    expect(chapters.some((c) => /licen[cs]e/i.test(c.title))).toBe(true);
    for (const chapter of chapters) expect(chapter.html).not.toMatch(/<(script|img|a|style|iframe)\b/i);
  });

  it('stores an EPUB, PDF and TXT with the original bytes', async () => {
    const files = [
      ['a.epub', await seedEpub()],
      ['b.pdf', pdf()],
      ['c.txt', Buffer.from('CHAPTER I\n\nIt was a <dark> night.\n\nCHAPTER II\n\nMorning came.')],
    ] as const;
    let txtBookId = '';
    for (const [name, bytes] of files) {
      const book = await shareable();
      await attachFile(book.id, bytes, name);
      txtBookId = book.id;
      const stored = await db().bookFile.findUniqueOrThrow({ where: { bookId: book.id } });
      expect(Buffer.from(stored.bytes!).equals(bytes)).toBe(true);
    }
    const txt = await db().bookChapter.findMany({ where: { bookId: txtBookId }, orderBy: { order: 'asc' } });
    expect(txt[0]).toMatchObject({ title: 'CHAPTER I' });
    expect(txt[0]!.html).toContain('&lt;dark&gt;');
  });
});

describe('starter books', () => {
  it('seeds 24 readable books across 8 genres, once', async () => {
    expect(await seedBooks()).toEqual({ created: 24, files: 24, missing: [] });
    const genres = await db().genre.findMany({ select: { _count: { select: { books: true } } } });
    expect(genres).toHaveLength(8);
    expect(genres.every((g) => g._count.books >= 3)).toBe(true);
    const book = await db().book.findFirstOrThrow({ where: { slug: 'dracula' } });
    await db().book.delete({ where: { id: book.id } });
    expect(await seedBooks()).toEqual({ created: 0, files: 0, missing: [] });
    expect(await db().book.count()).toBe(23);
  });
});

describe('chapter splitting', () => {
  it('joins a heading-only section to the chapter after it', async () => {
    const chapters = await parseEpub(await epub(['<h1>PROLOGUE</h1>', '<h2>The Storming</h2><p>It began.</p>', '<h2>THE END</h2>']));
    expect(chapters.map((c) => c.title)).toEqual(['PROLOGUE: The Storming', 'THE END']);
    expect(chapters[0]!.html).toContain('PROLOGUE');
    expect(chapters[0]!.html).toContain('It began.');
  });
});

describe('refused files', () => {
  it('rejects disguised and unknown files', async () => {
    const book = await shareable();
    await expect(attachFile(book.id, pdf(), 'book.epub')).rejects.toThrow(/not that type/);
    await expect(attachFile(book.id, Buffer.from('plain words'), 'book.pdf')).rejects.toThrow(/not that type/);
    await expect(attachFile(book.id, Buffer.from([0x4d, 0x5a, 0, 1, 2]), 'book.txt')).rejects.toThrow(/EPUB, PDF/);
    await expect(attachFile(book.id, await zip([['readme.txt', 'hello']]), 'book.epub')).rejects.toThrow(/not an EPUB/);
    await expect(attachFile(book.id, Buffer.alloc(15 * 1024 * 1024 + 1, 97), 'big.txt')).rejects.toThrow(/15 MB/);
    expect(await db().bookFile.count()).toBe(0);
  });

  it('strips scripts and external resources from a hostile EPUB', async () => {
    const hostile = await epub([
      `<h1>Chapter</h1><script>alert(1)</script><p onclick="alert(2)" style="background:url(https://evil.example/a)">Safe words</p>
       <img src="https://evil.example/track.png" /><iframe src="https://evil.example"></iframe>
       <a href="javascript:alert(3)">link text</a><link rel="stylesheet" href="https://evil.example/s.css" /><svg><script>x</script></svg>`,
    ]);
    const [chapter] = await parseEpub(hostile);
    expect(chapter!.html).toContain('Safe words');
    expect(chapter!.html).toContain('link text');
    expect(chapter!.html).not.toMatch(/script|onclick|style|img|iframe|evil|javascript|svg|href/i);
  });

  it('rejects path traversal, zip bombs and too many entries', async () => {
    const traversal = await epub(['<p>x</p>'], [['aaaaaaaaaaa', 'x']]);
    const renamed = Buffer.from(traversal.toString('latin1').replaceAll('aaaaaaaaaaa', '../../x.txt'), 'latin1');
    await expect(parseEpub(renamed)).rejects.toThrow(/not safe/);
    await expect(parseEpub(await epub(['<p>x</p>'], [['bomb.bin', Buffer.alloc(13 * 1024 * 1024)]]))).rejects.toThrow(/too large/);
    const many = Array.from({ length: 2001 }, (_, i): [string, string] => [`f${i}`, '']);
    await expect(parseEpub(await epub(['<p>x</p>'], many))).rejects.toThrow(/too large/);
  });
});

describe('access control', () => {
  async function setup() {
    const book = await shareable();
    await attachFile(book.id, await seedEpub(), 'x.epub');
    const owner = await createMember({ genres: ['mystery'] });
    await startCycle();
    const stranger = await createMember();
    const admin = await createMember({ role: 'admin' });
    return { book, owner, stranger, admin };
  }
  const download = (bookId: string, cookie?: string, view = false) =>
    fileRoute(request('GET', `/api/books/${bookId}/file${view ? '?view=1' : ''}`, { cookie }), params({ bookId }));
  const chapter = (bookId: string, cookie: string, order = '0') =>
    chapterRoute(request('GET', '/x', { cookie }), params({ bookId, order }));

  it('lets the assigned member and the admin in, and nobody else', async () => {
    const { book, owner, stranger, admin } = await setup();
    const own = await cookieFor(owner);
    const other = await cookieFor(stranger);
    expect((await download(book.id)).status).toBe(401);
    expect((await download(book.id, other)).status).toBe(404);
    expect((await chapter(book.id, other)).status).toBe(404);
    const progress = await progressRoute(
      request('PUT', '/x', { cookie: other, body: { position: '1', percent: 5 } }),
      params({ bookId: book.id }),
    );
    expect(progress.status).toBe(404);
    expect((await chapter(book.id, own)).status).toBe(200);
    expect((await download(book.id, await cookieFor(admin))).status).toBe(200);

    const response = await download(book.id, own);
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="mystery-1.epub"');
    expect(Buffer.from(await response.arrayBuffer()).equals(await seedEpub())).toBe(true);
  });

  it("respects the book's settings", async () => {
    const { book, owner } = await setup();
    const own = await cookieFor(owner);
    await db().book.update({ where: { id: book.id }, data: { allowDownload: false } });
    expect((await download(book.id, own)).status).toBe(403);
    await db().book.update({ where: { id: book.id }, data: { readInApp: false, allowDownload: true } });
    expect((await chapter(book.id, own)).status).toBe(403);
    await db().book.update({ where: { id: book.id }, data: { rightsBasis: 'no_file' } });
    expect((await download(book.id, own)).status).toBe(403);
  });

  it('sanitises chapters again when they are read', async () => {
    const { book, owner } = await setup();
    await db().bookChapter.update({
      where: { bookId_order: { bookId: book.id, order: 0 } },
      data: { html: '<p onclick="x()">Kept</p><script>x()</script><img src=x onerror=x()>' },
    });
    const body = (await (await chapter(book.id, await cookieFor(owner))).json()) as { html: string };
    expect(body.html).toBe('<p>Kept</p>');
  });

  it('saves the position and serves PDF byte ranges', async () => {
    const book = await shareable();
    await attachFile(book.id, pdf(3), 'p.pdf');
    const owner = await createMember({ genres: ['mystery'] });
    await startCycle();
    const cookie = await cookieFor(owner);
    await progressRoute(request('PUT', '/x', { cookie, body: { position: '2', percent: 66 } }), params({ bookId: book.id }));
    expect((await openReader(owner, book.id)).progress).toEqual({ position: '2', percent: 66 });
    const req = request('GET', '/x?view=1', { cookie });
    req.headers.set('range', 'bytes=0-4');
    const partial = await fileRoute(req, params({ bookId: book.id }));
    expect(partial.status).toBe(206);
    expect(await partial.text()).toBe('%PDF-');
  });

  it('only lets a never-assigned book be deleted', async () => {
    const { book, admin } = await setup();
    await expect(deleteBook(admin.id, book.id)).rejects.toThrow(/deactivated/);
    const [spare] = await createBooks('poetry', 1);
    await deleteBook(admin.id, spare!.id);
  });
});

describe('admin uploads', () => {
  it('needs a rights confirmation, then accepts the file', async () => {
    const admin = await createMember({ role: 'admin' });
    const cookie = await cookieFor(admin);
    const [genreId] = await genreIds('poetry');
    const input = { title: 'New', author: 'Me', genreId, description: 'd', readInApp: true, allowDownload: true, rightsBasis: 'own_work' };
    const create = (body: object) => createBookRoute(request('POST', '/x', { cookie, body }));
    expect((await create(input)).status).toBe(400);
    const { id } = (await (await create({ ...input, rightsConfirmed: true })).json()) as { id: string };

    const bytes = Buffer.from('A line of verse.\n\n'.repeat(250_000)); // 4.5 MB
    const begin = (rightsConfirmed: boolean) =>
      startUploadRoute(request('POST', '/x', { cookie, body: { filename: 'v.txt', size: bytes.length, rightsConfirmed } }));
    expect((await begin(false)).status).toBe(400);
    const { uploadId, url } = (await (await begin(true)).json()) as { uploadId: string; url: string };
    expect(url).toBe(`/api/admin/uploads/${uploadId}/content`);
    const send = (body: Buffer) =>
      contentRoute(
        new Request(`http://localhost:3000${url}`, {
          method: 'PUT',
          headers: { host: 'localhost:3000', origin: 'http://localhost:3000', cookie },
          body: new Uint8Array(body),
        }),
        params({ uploadId }),
      );
    expect((await send(bytes.subarray(0, 100))).status).toBe(400);
    expect((await send(bytes)).status).toBe(200);
    const done = await finishRoute(request('POST', '/x', { cookie, body: { bookId: id } }), params({ uploadId }));
    expect(done.status).toBe(200);
    expect((await db().bookFile.findUniqueOrThrow({ where: { bookId: id }, select: { size: true } })).size).toBe(bytes.length);
    expect(await db().upload.count()).toBe(0);
  });

  it('accepts only real images as covers', async () => {
    const admin = await createMember({ role: 'admin' });
    const [book] = await createBooks('poetry', 1);
    await expect(setCover(admin.id, book!.id, Buffer.from('<svg onload="x"/>'))).rejects.toThrow(/PNG/);
    // The first bytes of a PNG are not enough any more: the picture has to open.
    await expect(setCover(admin.id, book!.id, Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))).rejects.toThrow(/PNG/);
    const png = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#224466' } }).png().toBuffer();
    await setCover(admin.id, book!.id, png);
    expect((await db().book.findUniqueOrThrow({ where: { id: book!.id } })).coverImage).toContain(`/api/covers/${book!.id}`);
  });
});
