import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { startCycle } from '@/server/services/cycles';
import { deleteMessage, listMessages, markRead, sendMessage, wasMentioned } from '@/server/services/chat';
import { GET as membersRoute } from '@/app/api/groups/[groupId]/members/route';
import { backup, restore } from '../../scripts/backup-lib';
import { createBooks, createMember, cookieFor, params, request, resetDatabase } from '../helpers';

beforeEach(resetDatabase);
afterAll(disconnectDb);

async function setup() {
  await createBooks('mystery', 1);
  await createBooks('poetry', 1);
  const alice = await createMember({ genres: ['mystery'], name: 'Alice' });
  const bob = await createMember({ genres: ['mystery'], name: 'Bob' });
  const pia = await createMember({ genres: ['poetry'], name: 'Pia' });
  await startCycle();
  const groupOf = async (userId: string) => (await db().assignment.findFirstOrThrow({ where: { userId } })).groupId;
  return { alice, bob, pia, groupId: await groupOf(alice.id), otherGroup: await groupOf(pia.id) };
}

const message = (content: string, extra: { replyToId?: string; mentions?: string[]; isSpoiler?: boolean } = {}) => ({
  content,
  isSpoiler: false,
  clientId: randomUUID(),
  ...extra,
});

describe('replies', () => {
  it('shows the original author and a short quote', async () => {
    const { alice, bob, groupId } = await setup();
    const original = await sendMessage(alice, groupId, message(`A long thought. ${'word '.repeat(60)}`));
    const reply = await sendMessage(bob, groupId, message('Agreed', { replyToId: original.id }));
    expect(reply.replyTo).toMatchObject({ id: original.id, author: 'Alice', deleted: false });
    expect(reply.replyTo!.quote.length).toBeLessThanOrEqual(121);
  });

  it('refuses an original from another group', async () => {
    const { alice, pia, groupId, otherGroup } = await setup();
    const elsewhere = await sendMessage(pia, otherGroup, message('private to poets'));
    await expect(sendMessage(alice, groupId, message('peek', { replyToId: elsewhere.id }))).rejects.toThrow(/not in this discussion/);
    await expect(sendMessage(alice, groupId, message('peek', { replyToId: randomUUID() }))).rejects.toThrow(/not in this discussion/);
    expect(await db().message.count({ where: { groupId } })).toBe(0);
  });

  it('never repeats spoiler or deleted text, and resends replies when the original is deleted', async () => {
    const { alice, bob, groupId } = await setup();
    const spoiler = await sendMessage(alice, groupId, message('the butler', { isSpoiler: true }));
    const plain = await sendMessage(alice, groupId, message('soon gone'));
    expect((await sendMessage(bob, groupId, message('hm', { replyToId: spoiler.id }))).replyTo).toMatchObject({ quote: '', isSpoiler: true });
    const reply = await sendMessage(bob, groupId, message('ok', { replyToId: plain.id }));
    await db().message.updateMany({ data: { updatedAt: new Date(Date.now() - 60_000) } });
    const since = new Date(Date.now() - 1000);
    await deleteMessage(alice, plain.id);
    const changed = (await listMessages(bob, groupId, { since })).messages;
    expect(changed.find((m) => m.id === reply.id)!.replyTo).toMatchObject({ deleted: true, quote: '' });
    expect(JSON.stringify(changed)).not.toContain('soon gone');
  });
});

describe('tags', () => {
  it('lists and accepts only members of the group, and stores their ids', async () => {
    const { alice, bob, pia, groupId } = await setup();
    const members = async (user: typeof alice) =>
      membersRoute(request('GET', '/x', { cookie: await cookieFor(user) }), params({ groupId }));
    expect(await (await members(alice)).json()).toEqual({ members: [{ id: bob.id, name: 'Bob' }] });
    expect((await members(pia)).status).toBe(404);

    const sent = await sendMessage(alice, groupId, message('@Bob and @Pia, thoughts?', { mentions: [bob.id, pia.id] }));
    expect(sent.mentions).toEqual([{ userId: bob.id, label: 'Bob' }]);
    expect(await db().messageMention.findMany({ select: { userId: true } })).toEqual([{ userId: bob.id }]);
    // A tag that is not in the text is not a tag.
    expect((await sendMessage(alice, groupId, message('hello', { mentions: [bob.id] }))).mentions).toEqual([]);
  });

  it('says "mentioned you" until the chat is opened', async () => {
    const { alice, bob, groupId } = await setup();
    expect(await wasMentioned(bob.id, groupId)).toBe(false);
    const sent = await sendMessage(alice, groupId, message('@Bob look', { mentions: [bob.id] }));
    expect(await wasMentioned(bob.id, groupId)).toBe(true);
    expect((await listMessages(bob, groupId)).messages[0]!.mentionsMe).toBe(true);
    await markRead(bob, groupId);
    expect(await wasMentioned(bob.id, groupId)).toBe(false);
    await sendMessage(alice, groupId, message('@Bob again', { mentions: [bob.id] }));
    await deleteMessage(alice, (await db().message.findFirstOrThrow({ orderBy: { createdAt: 'desc' } })).id);
    expect(await wasMentioned(bob.id, groupId)).toBe(false);
    expect(sent.mentions).toHaveLength(1);
  });
});

describe('backup with replies', () => {
  it('restores replies whose original was changed later, and accepts backups without newer columns', async () => {
    const { alice, bob, groupId } = await setup();
    const original = await sendMessage(alice, groupId, message('first'));
    await sendMessage(bob, groupId, message('@Alice second', { replyToId: original.id, mentions: [alice.id] }));
    await db().message.update({ where: { id: original.id }, data: { isSpoiler: true } }); // now stored after its reply
    const folder = await mkdtemp(path.join(os.tmpdir(), 'gbc-replies-'));
    const connection = { connectionString: process.env.DATABASE_URL! };
    try {
      await backup(connection, folder);
      await resetDatabase();
      await restore(connection, folder);
      expect(await db().message.count({ where: { replyToId: original.id } })).toBe(1);
      expect(await db().messageMention.count()).toBe(1);

      // As if the backup had been taken before replies existed.
      const file = path.join(folder, 'tables', 'Message.jsonl.gz');
      const rows = gunzipSync(await readFile(file)).toString().trim().split('\n');
      const old = rows.map((line) => {
        const row = JSON.parse(line) as Record<string, unknown>;
        delete row.replyToId;
        delete row.isSpoiler; // a column with a default
        return JSON.stringify(row);
      });
      await writeFile(file, gzipSync(`${old.join('\n')}\n`));
      await restore(connection, folder);
      expect(await db().message.count({ where: { replyToId: null, isSpoiler: false } })).toBe(2);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
