import { z } from 'zod';
import { db, isUniqueViolation } from '../db';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import { realtime } from '../adapters/realtime';
import type { SessionUser } from '../auth/session';
import { requireGroup } from './access';
import { audit } from './audit';
import { rateLimit } from './rate-limit';
import { quoteSchema, resolveQuote, toQuote } from './passages';
import type { Quote } from '@/lib/passage';

type Viewer = Pick<SessionUser, 'id' | 'role'>;

export const PAGE_SIZE = 30;
export const SEND_LIMIT = { count: 10, seconds: 10 };

export const sendSchema = z.object({
  content: z.string().trim().max(2000, 'Messages can be up to 2,000 characters.'),
  /** A passage from the book; with one, the comment is optional. */
  quote: quoteSchema.optional(),
  isSpoiler: z.boolean().default(false),
  clientId: z.uuid(),
  replyToId: z.uuid().optional(),
  mentions: z.array(z.uuid()).max(20).optional(),
}).refine((v) => v.content || v.quote, { message: 'Write a message first.' });

const QUOTE_LENGTH = 120;

const fields = {
  id: true, content: true, isSpoiler: true, clientId: true, createdAt: true, updatedAt: true, deletedAt: true,
  user: { select: { id: true, name: true } },
  mentions: { select: { userId: true, label: true } },
  quote: true,
  replyTo: { select: { id: true, content: true, isSpoiler: true, deletedAt: true, user: { select: { name: true } } } },
} as const;

type Row = {
  id: string; content: string; isSpoiler: boolean; clientId: string; createdAt: Date; updatedAt: Date;
  deletedAt: Date | null; user: { id: string; name: string } | null;
  mentions: { userId: string; label: string }[];
  quote: Parameters<typeof toQuote>[0] | null;
  replyTo: { id: string; content: string; isSpoiler: boolean; deletedAt: Date | null; user: { name: string } | null } | null;
};

export type ReplyDto = { id: string; author: string | null; quote: string; deleted: boolean; isSpoiler: boolean };

export type MessageDto = {
  id: string; clientId: string; content: string; isSpoiler: boolean; createdAt: string; updatedAt: string;
  deleted: boolean; author: { name: string } | null; mine: boolean;
  replyTo: ReplyDto | null; mentions: { userId: string; label: string }[]; mentionsMe: boolean;
  quote: Quote | null;
};

/** What a reply shows of the original. Nothing of a deleted or spoiler message is repeated. */
function replyDto(original: Row['replyTo']): ReplyDto | null {
  if (!original) return null;
  const deleted = original.deletedAt !== null;
  // A quote sent without a comment has no words of its own to repeat.
  const text = original.content.replace(/\s+/g, ' ') || 'A passage from the book';
  return {
    id: original.id,
    author: original.user?.name ?? null,
    quote: deleted || original.isSpoiler ? '' : text.length > QUOTE_LENGTH ? `${text.slice(0, QUOTE_LENGTH)}…` : text,
    deleted,
    isSpoiler: original.isSpoiler,
  };
}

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
  replyTo: m.deletedAt ? null : replyDto(m.replyTo),
  mentions: m.deletedAt ? [] : m.mentions,
  mentionsMe: !m.deletedAt && m.mentions.some((t) => t.userId === viewer.id),
  quote: m.deletedAt || !m.quote ? null : toQuote(m.quote),
});

/**
 * Newest page by default; `before` (a message id) pages back in time; `since` returns everything
 * created or deleted after that moment, for catching up after a dropped connection.
 */
export async function listMessages(viewer: Viewer, groupId: string, query: { before?: string; since?: Date } = {}) {
  const group = await requireGroup(viewer, groupId);
  const archived = group.archivedAt !== null;
  // Where the viewer has got to, so that quotes from further on can be kept hidden.
  const position =
    (await db().readingProgress.findUnique({
      where: { userId_bookId: { userId: viewer.id, bookId: group.bookId } },
      select: { position: true },
    }))?.position ?? null;
  if (query.since) {
    // The overlap covers messages that were still being committed at the time of the last fetch.
    const rows = await db().message.findMany({
      where: { groupId, updatedAt: { gt: new Date(query.since.getTime() - 5000) } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 200,
      select: fields,
    });
    return { messages: rows.map(toDto(viewer)), hasMore: rows.length === 200, archived, position };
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
  return { messages: rows.slice(0, PAGE_SIZE).reverse().map(toDto(viewer)), hasMore, archived, position };
}

const archivedError = () => conflict('This discussion is archived and can no longer receive messages.');

export async function sendMessage(viewer: Viewer, groupId: string, input: z.infer<typeof sendSchema>) {
  const group = await requireGroup(viewer, groupId);
  if (group.archivedAt) throw archivedError();
  if (group.clubStatus && group.clubStatus !== 'active') {
    throw conflict('This club is paused. Messages can be read but not sent.');
  }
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
  const { mentions = [], replyToId, quote, ...message } = input;
  const passage = quote ? await resolveQuote(viewer, groupId, quote) : null;
  if (replyToId && !(await db().message.findFirst({ where: { id: replyToId, groupId }, select: { id: true } }))) {
    throw badRequest('The message you are replying to is not in this discussion.');
  }
  // Only members of this group can be tagged, and only where their name really appears.
  const tagged = mentions.length
    ? (await groupMembers(groupId, group.clubId, { id: { in: mentions, not: viewer.id } })).filter((m) => message.content.includes(`@${m.name}`))
    : [];

  let row: Row;
  try {
    row = await db().$transaction(async (tx) => {
      // Holding the group row stops the cycle from ending between this check and the insert.
      const [open] = await tx.$queryRaw<{ open: boolean }[]>`
        SELECT "archivedAt" IS NULL AS open FROM app."Group" WHERE "id" = ${groupId} FOR SHARE`;
      if (!open?.open) throw archivedError();
      return tx.message.create({
        data: {
          groupId,
          userId: viewer.id,
          replyToId,
          ...message,
          mentions: { create: tagged.map((m) => ({ userId: m.id, label: m.name })) },
          quote: passage ? { create: passage } : undefined,
        },
        select: fields,
      });
    });
  } catch (error) {
    const raced = isUniqueViolation(error) ? await existing() : null;
    if (raced) return toDto(viewer)(raced);
    throw error;
  }
  await realtime().publish(groupId, { type: 'message.created', id: row.id });
  return toDto(viewer)(row);
}

const groupMembers = (groupId: string, clubId: string | null, where: { id?: { in?: string[]; not?: string } } = {}) =>
  db().user.findMany({
    where: {
      assignments: { some: { groupId } },
      suspendedAt: null,
      // Someone who has left the club is no longer in its chats.
      ...(clubId ? { clubs: { some: { clubId, status: 'active' } } } : {}),
      ...where,
    },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });

/** The people in this group that the viewer can tag. */
export async function listTaggable(viewer: Viewer, groupId: string) {
  const group = await requireGroup(viewer, groupId);
  return groupMembers(groupId, group.clubId, { id: { not: viewer.id } });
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

/**
 * People delete their own messages; the admin moderates general chats and a Host their club's.
 * In a private club the site owner can act only on a message that has been reported.
 */
export async function deleteMessage(viewer: Viewer, messageId: string) {
  const message = await db().message.findUnique({
    where: { id: messageId },
    select: {
      id: true, groupId: true, userId: true, deletedAt: true,
      group: { select: { cycle: { select: { clubId: true } } } },
      reports: { where: { status: 'open' }, select: { id: true } },
    },
  });
  if (!message) throw notFound('That message');
  const clubId = message.group.cycle.clubId;
  const owner = viewer.role === 'admin';
  const reported = message.reports.length > 0;
  let canModerate = owner && reported;
  try {
    canModerate = (await requireGroup(viewer, message.groupId)).canModerate || canModerate;
  } catch (error) {
    if (!canModerate) throw error;
  }
  const own = message.userId === viewer.id;
  if (!own && !canModerate) throw forbidden('You can only delete your own messages.');
  const ownerReview = owner && reported && clubId !== null;
  if (message.deletedAt && !ownerReview) return;
  // A reported club message is kept, unseen by members, until the owner has looked at it.
  const keep = clubId !== null && reported && !owner;
  await db().$transaction(async (tx) => {
    await tx.message.update({
      where: { id: messageId },
      data: { deletedAt: message.deletedAt ?? new Date(), ...(keep ? {} : { content: '' }) },
    });
    if (!keep) await tx.messageReport.updateMany({ where: { messageId, status: 'open' }, data: { status: 'removed' } });
    // Replies show the original, so readers catching up must fetch them again too.
    await tx.message.updateMany({ where: { replyToId: messageId }, data: { updatedAt: new Date() } });
    if (ownerReview) await tx.club.update({ where: { id: clubId }, data: { strikeAt: new Date() } });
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

/** Whether someone has tagged this member since they last opened the chat. */
export async function wasMentioned(userId: string, groupId: string): Promise<boolean> {
  const state = await db().groupReadState.findUnique({ where: { userId_groupId: { userId, groupId } } });
  const found = await db().messageMention.findFirst({
    where: {
      userId,
      message: { groupId, deletedAt: null, ...(state ? { createdAt: { gt: state.lastReadAt } } : {}) },
    },
    select: { userId: true },
  });
  return found !== null;
}
