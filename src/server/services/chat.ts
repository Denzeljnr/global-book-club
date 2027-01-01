import { z } from 'zod';
import { db, isUniqueViolation } from '../db';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import { realtime } from '../adapters/realtime';
import type { SessionUser } from '../auth/session';
import { requireGroup } from './access';
import { audit } from './audit';
import { rateLimit } from './rate-limit';

type Viewer = Pick<SessionUser, 'id' | 'role'>;

export const PAGE_SIZE = 30;
export const SEND_LIMIT = { count: 10, seconds: 10 };

export const sendSchema = z.object({
  content: z.string().trim().min(1, 'Write a message first.').max(2000, 'Messages can be up to 2,000 characters.'),
  isSpoiler: z.boolean().default(false),
  clientId: z.uuid(),
});

const fields = {
  id: true, content: true, isSpoiler: true, clientId: true, createdAt: true, updatedAt: true, deletedAt: true,
  user: { select: { id: true, name: true } },
} as const;

type Row = {
  id: string; content: string; isSpoiler: boolean; clientId: string; createdAt: Date; updatedAt: Date;
  deletedAt: Date | null; user: { id: string; name: string } | null;
};

export type MessageDto = {
  id: string; clientId: string; content: string; isSpoiler: boolean; createdAt: string; updatedAt: string;
  deleted: boolean; author: { name: string } | null; mine: boolean;
};

const toDto = (viewer: Viewer) => (m: Row): MessageDto => ({
  id: m.id,
  clientId: m.clientId,
  content: m.deletedAt ? '' : m.content,
  isSpoiler: m.isSpoiler,
  createdAt: m.createdAt.toISOString(),
  updatedAt: m.updatedAt.toISOString(),
  deleted: m.deletedAt !== null,
  author: m.user ? { name: m.user.name } : null,
  mine: m.user?.id === viewer.id,
});

/**
 * Newest page by default; `before` (a message id) pages back in time; `since` returns everything
 * created or deleted after that moment, for catching up after a dropped connection.
 */
export async function listMessages(viewer: Viewer, groupId: string, query: { before?: string; since?: Date } = {}) {
  const group = await requireGroup(viewer, groupId);
  const archived = group.archivedAt !== null;
  if (query.since) {
    // The overlap covers messages that were still being committed at the time of the last fetch.
    const rows = await db().message.findMany({
      where: { groupId, updatedAt: { gt: new Date(query.since.getTime() - 5000) } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
      select: fields,
    });
    return { messages: rows.map(toDto(viewer)), hasMore: rows.length === 200, archived };
  }
  let cursor: { createdAt: Date; id: string } | null = null;
  if (query.before) {
    cursor = await db().message.findFirst({ where: { id: query.before, groupId }, select: { createdAt: true, id: true } });
    if (!cursor) throw badRequest('Those older messages could not be loaded.');
  }
  const rows = await db().message.findMany({
    where: {
      groupId,
      ...(cursor
        ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: PAGE_SIZE + 1,
    select: fields,
  });
  const hasMore = rows.length > PAGE_SIZE;
  return { messages: rows.slice(0, PAGE_SIZE).reverse().map(toDto(viewer)), hasMore, archived };
}

const archivedError = () => conflict('This discussion is archived and can no longer receive messages.');

export async function sendMessage(viewer: Viewer, groupId: string, input: z.infer<typeof sendSchema>) {
  const group = await requireGroup(viewer, groupId);
  if (group.archivedAt) throw archivedError();
  const existing = () =>
    db().message.findUnique({
      where: { userId_clientId: { userId: viewer.id, clientId: input.clientId } },
      select: { ...fields, groupId: true },
    });
  // A retry of a message that did arrive returns it, without counting against the limit.
  const duplicate = await existing();
  if (duplicate) {
    if (duplicate.groupId !== groupId) throw badRequest('That message was already sent elsewhere.');
    return toDto(viewer)(duplicate);
  }
  await rateLimit(`message:${viewer.id}`, SEND_LIMIT.count, SEND_LIMIT.seconds);
  let row: Row;
  try {
    row = await db().$transaction(async (tx) => {
      // Holding the group row stops the cycle from ending between this check and the insert.
      const [open] = await tx.$queryRaw<{ open: boolean }[]>`
        SELECT "archivedAt" IS NULL AS open FROM app."Group" WHERE "id" = ${groupId} FOR SHARE`;
      if (!open?.open) throw archivedError();
      return tx.message.create({ data: { groupId, userId: viewer.id, ...input }, select: fields });
    });
  } catch (error) {
    const raced = isUniqueViolation(error) ? await existing() : null;
    if (raced) return toDto(viewer)(raced);
    throw error;
  }
  await realtime().publish(groupId, { type: 'message.created', id: row.id });
  return toDto(viewer)(row);
}

async function findMessage(viewer: Viewer, messageId: string) {
  const message = await db().message.findUnique({
    where: { id: messageId },
    select: { id: true, groupId: true, userId: true, deletedAt: true },
  });
  if (!message) throw notFound('That message');
  await requireGroup(viewer, message.groupId);
  return message;
}

export async function deleteMessage(viewer: Viewer, messageId: string) {
  const message = await findMessage(viewer, messageId);
  const own = message.userId === viewer.id;
  if (!own && viewer.role !== 'admin') throw forbidden('You can only delete your own messages.');
  if (message.deletedAt) return;
  await db().$transaction(async (tx) => {
    await tx.message.update({ where: { id: messageId }, data: { deletedAt: new Date(), content: '' } });
    await tx.messageReport.updateMany({ where: { messageId, status: 'open' }, data: { status: 'removed' } });
    if (!own) await audit(viewer.id, 'message.delete', messageId, tx);
  });
  await realtime().publish(message.groupId, { type: 'message.deleted', id: messageId });
}

export async function reportMessage(viewer: Viewer, messageId: string, reason: string) {
  const message = await findMessage(viewer, messageId);
  if (message.deletedAt) throw badRequest('That message has already been deleted.');
  if (message.userId === viewer.id) throw badRequest('You cannot report your own message.');
  await rateLimit(`report:${viewer.id}`, 20, 3600);
  await db().messageReport.upsert({
    where: { messageId_reporterId: { messageId, reporterId: viewer.id } },
    create: { messageId, reporterId: viewer.id, reason },
    update: { reason },
  });
}

export async function markRead(viewer: Viewer, groupId: string) {
  await requireGroup(viewer, groupId);
  const lastReadAt = new Date();
  await db().groupReadState.upsert({
    where: { userId_groupId: { userId: viewer.id, groupId } },
    create: { userId: viewer.id, groupId, lastReadAt },
    update: { lastReadAt },
  });
}

export async function unreadCount(userId: string, groupId: string): Promise<number> {
  const state = await db().groupReadState.findUnique({ where: { userId_groupId: { userId, groupId } } });
  return db().message.count({
    where: {
      groupId,
      deletedAt: null,
      OR: [{ userId: null }, { userId: { not: userId } }],
      ...(state ? { createdAt: { gt: state.lastReadAt } } : {}),
    },
  });
}
