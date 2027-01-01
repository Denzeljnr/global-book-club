import { createHash, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { activeByGenre, listDrafts } from '@/server/services/book-import';
import { setBookActive } from '@/server/services/books';
import { startCycle } from '@/server/services/cycles';
import { POST as importRoute } from '@/app/api/admin/books/import/route';
import { POST as activateRoute } from '@/app/api/admin/books/activate/route';
import { POST as lookupRoute } from '@/app/api/admin/books/lookup/route';
import { POST as startUploadRoute } from '@/app/api/admin/uploads/route';
import { PUT as contentRoute } from '@/app/api/admin/uploads/[uploadId]/content/route';
import { POST as finishRoute } from '@/app/api/admin/uploads/[uploadId]/finish/route';
import { cookieFor, createBooks, createMember, genreIds, params, request, resetDatabase } from '../helpers';

beforeEach(resetDatabase);
afterEach(() => vi.restoreAllMocks());
afterAll(disconnectDb);

async function setup() {
  const admin = await createMember({ role: 'admin' });
  const cookie = await cookieFor(admin);
  const [genreId] = await genreIds('poetry');
  const draft = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(), title: 'A Book', author: 'A. Writer', genreId, externalUrl: '', rightsBasis: 'no_file', ...over,
  });
  const save = (body: unknown, as = cookie) => importRoute(request('POST', '/api/admin/books/import', { cookie: as, body }));
  const activate = (ids: string[]) => activateRoute(request('POST', '/api/admin/books/activate', { cookie, body: { ids } }));
  const upload = async (bookId: string, text: string) => {
    const bytes = Buffer.from(text);
    const started = await (await startUploadRoute(request('POST', '/api/admin/uploads', { cookie, body: { filename: 'b.txt', size: bytes.length, rightsConfirmed: true } }))).json();
    const put = new Request(`http://localhost:3000${started.url}`, { method: 'PUT', headers: { origin: 'http://localhost:3000', host: 'localhost:3000', cookie }, body: new Uint8Array(bytes) });
    await contentRoute(put, params({ uploadId: started.uploadId }));
    return finishRoute(request('POST', '/x', { cookie, body: { bookId } }), params({ uploadId: started.uploadId }));
  };
  return { admin, cookie, draft, save, activate, upload };
}

describe('importing books', () => {
  it('is for the admin only', async () => {
    const { draft, save } = await setup();
    const member = await cookieFor(await createMember());
    expect((await save(draft(), member)).status).toBe(403);
    expect((await lookupRoute(request('POST', '/x', { cookie: member, body: { title: 'x', author: '' } }))).status).toBe(403);
    expect((await activateRoute(request('POST', '/x', { cookie: member, body: { ids: [randomUUID()] } }))).status).toBe(403);
    expect(await db().book.count()).toBe(0);
  });

  it('saves an inactive details-only draft, once however often it is asked', async () => {
    const { draft, save } = await setup();
    const body = draft({ externalUrl: 'https://example.org/buy' });
    expect((await save(body)).status).toBe(200);
    // A lost answer: the same request again, then again after a correction.
    expect((await Promise.all([save(body), save(body)])).map((r) => r.status)).toEqual([200, 200]);
    expect((await save({ ...body, title: 'Corrected' })).status).toBe(200);
    const books = await db().book.findMany({ include: { file: true } });
    expect(books).toHaveLength(1);
    expect(books[0]).toMatchObject({
      title: 'Corrected', isActive: false, isDraft: true, rightsBasis: 'no_file', description: '', coverImage: null,
      externalUrl: 'https://example.org/buy', file: null, rightsConfirmedAt: null,
    });
    expect(await db().auditLog.count({ where: { action: 'book.import' } })).toBe(1);
  });

  it('needs rights for a file, and one refused file does not affect the next', async () => {
    const { draft, save, upload } = await setup();
    expect((await save(draft({ rightsBasis: 'own_work' }))).status).toBe(400);
    expect((await save(draft({ externalUrl: 'http://example.org' }))).status).toBe(400);
    const without = draft();
    await save(without);
    expect((await upload(without.id, 'Some words.')).status).toBe(400);

    const first = draft({ rightsBasis: 'own_work', rightsConfirmed: true });
    const second = draft({ rightsBasis: 'licensed', rightsConfirmed: true });
    await save(first);
    await save(second);
    const blocked = 'A file the owner removed.';
    await db().blockedFile.create({ data: { sha256: createHash('sha256').update(blocked).digest('hex') } });
    const refused = await upload(first.id, blocked);
    expect([refused.status, (await refused.json()).error]).toEqual([400, expect.stringContaining('cannot be uploaded')]);
    expect((await upload(second.id, 'Chapter 1\n\nWords.')).status).toBe(200);
    expect(await db().bookFile.count()).toBe(1);
    expect((await listDrafts()).map((d) => d.file?.fileType ?? null).sort()).toEqual([null, null, 'txt'].sort());
  });

  it('takes 100 books at once, shows nobody until they are activated, and only those chosen', async () => {
    const { draft, save, activate } = await setup();
    const drafts = Array.from({ length: 100 }, (_, i) => draft({ title: `Imported ${i + 1}` }));
    const statuses = await Promise.all(
      Array.from({ length: 10 }, async (_, n) => {
        const results = [];
        for (const body of drafts.slice(n * 10, n * 10 + 10)) results.push((await save(body)).status);
        return results;
      }),
    );
    expect(statuses.flat().filter((s) => s === 200)).toHaveLength(100);
    expect(await listDrafts()).toHaveLength(100);
    await createMember({ genres: ['poetry'] });
    await expect(startCycle()).rejects.toThrow(/no active books/);
    expect((await activeByGenre()).find((g) => g.name === 'Poetry')!.books).toBe(0);

    const response = await activate(drafts.slice(0, 60).map((d) => d.id));
    expect(await response.json()).toEqual({ activated: 60 });
    expect(await db().book.count({ where: { isActive: true, isDraft: false } })).toBe(60);
    expect(await listDrafts()).toHaveLength(40);
    expect((await activeByGenre()).find((g) => g.name === 'Poetry')!.books).toBe(60);
    // Asking again changes nothing, and an activated book cannot be overwritten by a late retry.
    expect(await (await activate([drafts[0]!.id])).json()).toEqual({ activated: 0 });
    expect((await save({ ...drafts[0], title: 'Late' })).status).toBe(409);
  });

  it('stops being a draft when activated from the book list, and other inactive books are not drafts', async () => {
    const { admin, draft, save, activate } = await setup();
    const body = draft();
    await save(body);
    await setBookActive(admin.id, body.id, true);
    await setBookActive(admin.id, body.id, false);
    const [old] = await createBooks('poetry', 1);
    await db().book.update({ where: { id: old!.id }, data: { isActive: false } });
    expect(await listDrafts()).toHaveLength(0);
    expect(await (await activate([body.id, old!.id])).json()).toEqual({ activated: 0 });
  });

  it('gives members a book that opens in the app when all else is equal', async () => {
    const { draft, save, upload, activate } = await setup();
    const plain = draft({ title: 'Details only' });
    const readable = draft({ title: 'Readable', rightsBasis: 'own_work', rightsConfirmed: true });
    await save(plain);
    await save(readable);
    await upload(readable.id, 'Words to read.');
    await activate([plain.id, readable.id]);
    const member = await createMember({ genres: ['poetry'] });
    await startCycle();
    expect((await db().assignment.findFirstOrThrow({ where: { userId: member.id } })).bookId).toBe(readable.id);
  });
});

describe('looking books up on Open Library', () => {
  const lookUp = async (cookie: string, body: unknown) => (await lookupRoute(request('POST', '/x', { cookie, body }))).json();

  it('sends only the title and author, and ignores results for a different book', async () => {
    const { cookie } = await setup();
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        docs: [
          { title: 'Something Else Entirely', author_name: ['Wrong Person'], subject: ['Cookery'] },
          { title: 'Dracula', author_name: ['Bram Stoker'], first_publish_year: 1897, subject: ['Vampires'] },
        ],
      }),
    );
    expect(await lookUp(cookie, { title: 'Dracula', author: '', extra: 'never sent' })).toEqual({
      available: true, author: 'Bram Stoker', year: 1897, subjects: ['Vampires'],
    });
    const [url, init] = fetch.mock.calls[0]!;
    expect(Object.fromEntries((url as URL).searchParams)).toEqual({
      title: 'Dracula', fields: 'title,author_name,first_publish_year,subject', limit: '5',
    });
    expect(init!.headers).toEqual({ 'user-agent': 'GlobalBookClub/1.0', accept: 'application/json' });
  });

  it('says so, without failing, when Open Library is unavailable', async () => {
    const { cookie } = await setup();
    const gone = { available: false, subjects: [] };
    expect(await lookUp(cookie, { title: 'Dracula', author: '' })).toEqual(gone);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('busy', { status: 503 })).mockResolvedValueOnce(new Response('<html>'));
    expect(await lookUp(cookie, { title: 'Dracula', author: '' })).toEqual(gone);
    expect(await lookUp(cookie, { title: 'Dracula', author: '' })).toEqual(gone);
  });
});
