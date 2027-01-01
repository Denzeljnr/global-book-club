import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { startCycle, endCycle } from '@/server/services/cycles';
import { attachFile } from '@/server/services/books';
import { deleteMessage, listMessages, sendMessage, sendSchema } from '@/server/services/chat';
import { listPassages, locate } from '@/server/services/passages';
import { listReports } from '@/server/services/admin';
import { reportMessage } from '@/server/services/chat';
import { GET as passagesRoute } from '@/app/api/groups/[groupId]/passages/route';
import { isAhead } from '@/lib/passage';
import { createBooks, createMember, cookieFor, params, request, resetDatabase } from '../helpers';
import { epub, pdf } from '../fixtures';

beforeEach(resetDatabase);
afterAll(disconnectDb);

const ONE = '<h1>One</h1><p>The night was <em>very</em> dark.</p><p>Nobody spoke a word.</p>';
const TWO = '<h1>Two</h1><p>Morning came at last. “Where is it?” she asked.</p>';

async function setup(file: Buffer | Promise<Buffer> = epub([ONE, TWO]), name = 'b.epub') {
  for (const genre of ['mystery', 'poetry']) {
    const [book] = await createBooks(genre, 1);
    await db().book.update({ where: { id: book!.id }, data: { rightsBasis: 'own_work' } });
    await attachFile(book!.id, await file, name);
  }
  const alice = await createMember({ genres: ['mystery'], name: 'Alice' });
  const bob = await createMember({ genres: ['mystery'], name: 'Bob' });
  const pia = await createMember({ genres: ['poetry'], name: 'Pia' });
  await startCycle();
  const assignment = async (userId: string) => db().assignment.findFirstOrThrow({ where: { userId } });
  const mine = await assignment(alice.id);
  return { alice, bob, pia, groupId: mine.groupId, bookId: mine.bookId, otherGroup: (await assignment(pia.id)).groupId };
}

const quoting = (text: string, extra: { chapter?: number; page?: number; start?: number } = { chapter: 0 }, content = '') =>
  sendSchema.parse({ content, clientId: randomUUID(), quote: { text, ...extra } });

describe('finding a passage', () => {
  it('ignores layout and picks the occurrence nearest to where it was', () => {
    const text = 'a cat sat.\nThe dog ran. a cat\n sat.';
    expect(locate(text, 'a  cat sat.', 0)).toMatchObject({ start: 0, text: 'a cat sat.' });
    expect(locate(text, 'acatsat.', 100)).toMatchObject({ start: 18, text: 'a cat sat.' });
    expect(locate(text, 'a bird', 0)).toBeNull();
  });

  it('knows what lies ahead of a reader', () => {
    const quote = { chapter: 2, page: null, fraction: 0.5 };
    expect(isAhead(quote, null)).toBe(true);
    expect(isAhead(quote, '1:0.9')).toBe(true);
    expect(isAhead(quote, '2:0.1')).toBe(true);
    expect(isAhead(quote, '2:0.45')).toBe(false);
    expect(isAhead(quote, '3:0')).toBe(false);
    expect(isAhead({ chapter: null, page: 4, fraction: 0 }, '3')).toBe(true);
    expect(isAhead({ chapter: null, page: 4, fraction: 0 }, '4')).toBe(false);
  });
});

describe('quoting the book', () => {
  it("stores the book's own words, with the chapter and position, even across paragraphs", async () => {
    const { alice, bob, groupId, bookId } = await setup();
    const sent = await sendMessage(alice, groupId, quoting('very  dark.\n\nNobody spoke'));
    expect(sent.content).toBe('');
    expect(sent.quote).toMatchObject({ bookId, text: 'very dark. Nobody spoke', chapter: 0, chapterTitle: 'One', page: null, available: true });
    expect(sent.quote!.start).toBeGreaterThan(0);
    expect((await listMessages(bob, groupId)).messages[0]!.quote).toEqual(sent.quote);
    const reply = await sendMessage(bob, groupId, { content: 'Yes', isSpoiler: false, clientId: randomUUID(), replyToId: sent.id });
    expect(reply.replyTo!.quote).toBe('A passage from the book');
  });

  it('refuses words that are not in the book, too many of them, and another group', async () => {
    const long = `<p>${'ab '.repeat(200)}</p>`;
    const { alice, pia, groupId, otherGroup } = await setup(epub([ONE, long]));
    await expect(sendMessage(alice, groupId, quoting('the butler did it'))).rejects.toThrow(/could not be found/);
    await expect(sendMessage(alice, groupId, quoting('dark', { chapter: 1 }))).rejects.toThrow(/could not be found/);
    await expect(sendMessage(alice, groupId, quoting('ab '.repeat(120), { chapter: 1 }))).rejects.toThrow(/300/);
    await expect(sendMessage(alice, otherGroup, quoting('dark'))).rejects.toThrow(/discussion could not be found/);
    await expect(sendMessage(pia, groupId, quoting('dark'))).rejects.toThrow(/discussion could not be found/);
    expect(await db().message.count()).toBe(0);
    expect(() => quoting('')).toThrow();
  });

  it('lists discussed passages to the group only, and drops deleted ones', async () => {
    const { alice, bob, pia, groupId } = await setup();
    const sent = await sendMessage(alice, groupId, quoting('Nobody spoke', { chapter: 0 }, 'spooky'));
    expect(await listPassages(bob, groupId, { chapter: 0 })).toMatchObject([{ messageId: sent.id, author: 'Alice', content: 'spooky' }]);
    expect(await listPassages(bob, groupId, { chapter: 1 })).toEqual([]);
    const outsider = await passagesRoute(request('GET', '/x?chapter=0', { cookie: await cookieFor(pia) }), params({ groupId }));
    expect(outsider.status).toBe(404);
    await reportMessage(bob, sent.id, 'not nice');
    expect((await listReports())[0]!.message.quote).toEqual({ text: 'Nobody spoke' });
    await deleteMessage(alice, sent.id);
    expect(await listPassages(bob, groupId, { chapter: 0 })).toEqual([]);
    expect((await listMessages(bob, groupId)).messages[0]!.quote).toBeNull();
  });

  it('finds the passage again after the file is replaced, or says it has gone', async () => {
    const { alice, groupId, bookId } = await setup();
    await sendMessage(alice, groupId, quoting('Nobody spoke a word.'));
    await sendMessage(alice, groupId, quoting('Morning came', { chapter: 1 }));
    await attachFile(bookId, await epub(['<h1>New</h1><p>Preface.</p>', ONE]), 'b.epub');
    const [moved, gone] = (await listMessages(alice, groupId)).messages;
    expect(moved!.quote).toMatchObject({ chapter: 1, chapterTitle: 'One', available: true });
    expect(gone!.quote).toMatchObject({ text: 'Morning came', available: false });
    expect(await listPassages(alice, groupId, { chapter: 1 })).toHaveLength(1);
  });

  it('keeps quotes readable in an archived chat', async () => {
    const { alice, groupId } = await setup();
    await sendMessage(alice, groupId, quoting('very dark'));
    await endCycle();
    const page = await listMessages(alice, groupId);
    expect(page.archived).toBe(true);
    expect(page.messages[0]!.quote!.text).toBe('very dark');
  });

  it('quotes a PDF by page', async () => {
    const { alice, groupId, bookId } = await setup(pdf(2), 'b.pdf');
    const sent = await sendMessage(alice, groupId, quoting('Page 2 of the test', { page: 2 }));
    expect(sent.quote).toMatchObject({ page: 2, chapter: null, text: 'Page 2 of the test' });
    await expect(sendMessage(alice, groupId, quoting('Page 2', { page: 1 }))).rejects.toThrow(/could not be found/);
    await attachFile(bookId, pdf(1), 'b.pdf');
    expect((await listMessages(alice, groupId)).messages[0]!.quote!.available).toBe(false);
  });
});
