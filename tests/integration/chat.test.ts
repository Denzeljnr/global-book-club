import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { resetEnvCache } from '@/server/env';
import { endCycle, startCycle } from '@/server/services/cycles';
import { deleteMessage, listMessages, markRead, reportMessage, sendMessage, unreadCount } from '@/server/services/chat';
import { deleteAccount } from '@/server/services/accounts';
import { listReports } from '@/server/services/admin';
import { hashPassword } from '@/server/auth/password';
import { GET as listRoute, POST as sendRoute } from '@/app/api/groups/[groupId]/messages/route';
import { GET as streamRoute } from '@/app/api/groups/[groupId]/stream/route';
import { GET as realtimeRoute } from '@/app/api/groups/[groupId]/realtime/route';
import { createBooks, createMember, cookieFor, params, request, resetDatabase } from '../helpers';

beforeEach(resetDatabase);
afterEach(() => vi.unstubAllGlobals());
afterAll(disconnectDb);

async function setup() {
  await createBooks('mystery', 2);
  const alice = await createMember({ genres: ['mystery'], name: 'Alice' });
  const bob = await createMember({ genres: ['mystery'], name: 'Bob' });
  await startCycle();
  const groupId = (await db().group.findFirstOrThrow()).id;
  const outsider = await createMember();
  const admin = await createMember({ role: 'admin' });
  return { alice, bob, outsider, admin, groupId };
}

const message = (content: string, isSpoiler = false) => ({ content, isSpoiler, clientId: randomUUID() });
const post = async (user: { id: string; tokenVersion: number }, groupId: string, body: object) =>
  sendRoute(request('POST', '/x', { cookie: await cookieFor(user), body }), params({ groupId }));

describe('membership', () => {
  it('is checked on every REST and live-update request', async () => {
    const { alice, outsider, admin, groupId } = await setup();
    const call = async (route: typeof listRoute, user: typeof alice) =>
      route(request('GET', '/x', { cookie: await cookieFor(user) }), params({ groupId }));
    for (const route of [listRoute, streamRoute, realtimeRoute]) {
      expect((await call(route, outsider)).status).toBe(404);
    }
    expect((await post(outsider, groupId, message('let me in'))).status).toBe(404);
    expect((await call(listRoute, alice)).status).toBe(200);
    expect((await call(listRoute, admin)).status).toBe(200);
    await expect(reportMessage(outsider, (await sendMessage(alice, groupId, message('hi'))).id, 'nosy')).rejects.toThrow();
  });
});

describe('sending', () => {
  it('saves, validates and keeps text as plain text', async () => {
    const { alice, groupId } = await setup();
    expect((await post(alice, groupId, message(''))).status).toBe(400);
    expect((await post(alice, groupId, message('x'.repeat(2001)))).status).toBe(400);
    expect((await post(alice, groupId, { content: 'x', clientId: 'nope' })).status).toBe(400);
    const saved = await sendMessage(alice, groupId, message('<b>bold?</b>', true));
    expect(saved).toMatchObject({ content: '<b>bold?</b>', isSpoiler: true, mine: true, author: { name: 'Alice' } });
  });

  it('creates one message however many times the same send is retried', async () => {
    const { alice, groupId } = await setup();
    const body = message('only once');
    const results = await Promise.all(Array.from({ length: 5 }, () => sendMessage(alice, groupId, body)));
    await sendMessage(alice, groupId, body);
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    expect(await db().message.count()).toBe(1);
  });

  it('is rate limited', async () => {
    const { alice, groupId } = await setup();
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await post(alice, groupId, message(`m${i}`))).status);
    expect(statuses).toEqual([...Array(10).fill(200), 429]);
  });
});

describe('history', () => {
  it('pages backwards with a cursor without gaps or repeats', async () => {
    const { alice, groupId } = await setup();
    const at = new Date('2027-01-10T10:00:00Z');
    await db().message.createMany({
      data: Array.from({ length: 75 }, (_, i) => ({
        groupId, userId: alice.id, content: `m${i}`, clientId: randomUUID(),
        // Several share a timestamp, so the id must break the tie.
        createdAt: new Date(at.getTime() + Math.floor(i / 3) * 1000),
      })),
    });
    const seen: string[] = [];
    let before: string | undefined;
    for (let page = 0; page < 3; page++) {
      const result = await listMessages(alice, groupId, { before });
      seen.push(...result.messages.map((m) => m.id));
      before = result.messages[0]!.id;
      expect(result.hasMore).toBe(page < 2);
    }
    expect(seen).toHaveLength(75);
    expect(new Set(seen).size).toBe(75);
  });

  it('returns what was sent or deleted while a client was disconnected', async () => {
    const { alice, bob, groupId } = await setup();
    const old = await sendMessage(alice, groupId, message('before'));
    await db().message.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 60_000), updatedAt: new Date(Date.now() - 60_000) } });
    const since = new Date(Date.now() - 20_000);
    await sendMessage(alice, groupId, message('while away'));
    await deleteMessage(alice, old.id);
    const caughtUp = await listMessages(bob, groupId, { since });
    expect(caughtUp.messages.map((m) => [m.content, m.deleted])).toEqual([['', true], ['while away', false]]);
  });

  it('counts unread messages from others until they are read', async () => {
    const { alice, bob, groupId } = await setup();
    await sendMessage(alice, groupId, message('one'));
    await sendMessage(alice, groupId, message('two'));
    expect(await unreadCount(bob.id, groupId)).toBe(2);
    expect(await unreadCount(alice.id, groupId)).toBe(0);
    await markRead(bob, groupId);
    expect(await unreadCount(bob.id, groupId)).toBe(0);
  });
});

describe('moderation', () => {
  it('lets members delete their own, and the admin delete any', async () => {
    const { alice, bob, admin, groupId } = await setup();
    const first = await sendMessage(alice, groupId, message('mine'));
    await expect(deleteMessage(bob, first.id)).rejects.toThrow(/your own/);
    await reportMessage(bob, first.id, 'rude words');
    await expect(reportMessage(alice, first.id, 'self')).rejects.toThrow();
    expect(await listReports()).toHaveLength(1);
    await deleteMessage(admin, first.id);
    expect(await listReports()).toHaveLength(0);
    expect((await listMessages(bob, groupId)).messages[0]).toMatchObject({ deleted: true, content: '' });
    expect(await db().auditLog.count({ where: { action: 'message.delete' } })).toBe(1);
  });

  it('keeps messages of a deleted account without a name', async () => {
    const { alice, bob, groupId } = await setup();
    await sendMessage(alice, groupId, message('goodbye'));
    await db().user.update({ where: { id: alice.id }, data: { passwordHash: await hashPassword('password-123') } });
    await deleteAccount(alice.id, 'password-123');
    expect((await listMessages(bob, groupId)).messages[0]).toMatchObject({ content: 'goodbye', author: null });
  });
});

describe('archived discussions', () => {
  it('stay readable but accept nothing new', async () => {
    const { alice, groupId } = await setup();
    await sendMessage(alice, groupId, message('in time'));
    await endCycle();
    expect((await post(alice, groupId, message('too late'))).status).toBe(409);
    const history = await listMessages(alice, groupId);
    expect(history.archived).toBe(true);
    expect(history.messages).toHaveLength(1);
  });
});

describe('live updates', () => {
  it('signals connected members after a message is saved', async () => {
    const { alice, bob, groupId } = await setup();
    const abort = new AbortController();
    const base = request('GET', '/x', { cookie: await cookieFor(bob) });
    const response = await streamRoute(new Request(base, { signal: abort.signal }), params({ groupId }));
    const reader = response.body!.getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    expect(await read()).toContain('retry');
    await sendMessage(alice, groupId, message('hello'));
    expect(await read()).toContain('data: changed');
    abort.abort();
    expect((await reader.read()).done).toBe(true);
  });

  it('sends Supabase only a content-free signal on an unguessable topic', async () => {
    const { alice, groupId } = await setup();
    const fetchMock = vi.fn(async (...args: [string, RequestInit]) => new Response(null, { status: args.length ? 202 : 500 }));
    vi.stubGlobal('fetch', fetchMock);
    Object.assign(process.env, { SUPABASE_URL: 'https://ref.supabase.test', SUPABASE_PUBLISHABLE_KEY: 'pk', SUPABASE_SECRET_KEY: 'sk' });
    resetEnvCache();
    try {
      await sendMessage(alice, groupId, message('private words'));
    } finally {
      Object.assign(process.env, { SUPABASE_URL: '', SUPABASE_PUBLISHABLE_KEY: '', SUPABASE_SECRET_KEY: '' });
      resetEnvCache();
    }
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://ref.supabase.test/realtime/v1/api/broadcast');
    expect(String(init.body)).not.toContain('private words');
    expect(String(init.body)).not.toContain(groupId);
  });
});

describe('Supabase Data API', () => {
  it('is shut out by row level security on every table', async () => {
    const open = await db().$queryRaw<unknown[]>`
      SELECT relname::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT relrowsecurity AND relname <> '_prisma_migrations'`;
    expect(open).toEqual([]);
  });
});
