// Every "may this person see that?" question is answered here. A refusal looks like "not found".
import { db } from '../db';
import { notFound } from '../errors';
import type { SessionUser } from '../auth/session';
import type { Prisma } from '@/generated/prisma/client';

type Viewer = Pick<SessionUser, 'id' | 'role'>;

/** A club the person currently belongs to. */
export const myClub = (userId: string) =>
  ({ status: { not: 'closed' }, members: { some: { userId, status: 'active' } } }) satisfies Prisma.ClubWhereInput;

/** The person's assignments that still count: general ones, and those in clubs they belong to. */
export const visibleAssignments = (userId: string) =>
  ({ userId, cycle: { OR: [{ clubId: null }, { club: myClub(userId) }] } }) satisfies Prisma.AssignmentWhereInput;

/** Membership of a club. The site owner gets no way in that other people do not have. */
export async function requireClub(userId: string, clubId: string) {
  const club = await db().club.findFirst({ where: { id: clubId, ...myClub(userId) } });
  if (!club) throw notFound('That club');
  return { ...club, isHost: club.hostId === userId };
}

export async function requireHost(userId: string, clubId: string) {
  const club = await requireClub(userId, clubId);
  if (!club.isHost) throw notFound('That club');
  return club;
}

/**
 * A member may open a general book they are or were assigned. A club's own book is for that club:
 * the Host, and members who were assigned it. Hidden books wait for the owner's review.
 */
export async function requireBookAccess(user: Viewer, bookId: string): Promise<void> {
  const book = await db().book.findUnique({
    where: { id: bookId },
    select: { clubId: true, hiddenAt: true, removedAt: true },
  });
  const refuse = () => notFound('That book');
  if (!book || book.removedAt || (book.hiddenAt && user.role !== 'admin')) throw refuse();
  if (book.clubId) {
    // The owner opens club books only through the audited moderation route.
    const club = await db().club.findFirst({ where: { id: book.clubId, ...myClub(user.id) }, select: { hostId: true } });
    if (!club) throw refuse();
    if (club.hostId === user.id) return;
  } else if (user.role === 'admin') return;
  const assigned = await db().assignment.findFirst({ where: { ...visibleAssignments(user.id), bookId }, select: { id: true } });
  if (!assigned) throw refuse();
}

/**
 * A general book's cover is for any member. A club book's cover is for that club's members only:
 * the site owner gets no way in, and a hidden or removed book shows none.
 */
export async function requireCoverAccess(userId: string, bookId: string) {
  const book = await db().book.findUnique({ where: { id: bookId }, select: { clubId: true, hiddenAt: true, removedAt: true } });
  const refuse = () => notFound('That cover');
  if (!book || book.removedAt) throw refuse();
  if (book.clubId) {
    const club = await db().club.findFirst({ where: { id: book.clubId, ...myClub(userId) }, select: { id: true } });
    if (!club || book.hiddenAt) throw refuse();
  }
  return book;
}

/**
 * General discussions are for their readers and the site admin. A club's discussions are for its
 * members (those who read it) and its Host, and for nobody else.
 */
export async function requireGroup(user: Viewer, groupId: string) {
  const group = await db().group.findUnique({
    where: { id: groupId },
    select: {
      id: true, name: true, bookId: true, cycleId: true, archivedAt: true,
      cycle: { select: { clubId: true, club: { select: { hostId: true, status: true, realtimeEpoch: true } } } },
    },
  });
  const refuse = () => notFound('That discussion');
  if (!group) throw refuse();
  const { cycle, ...rest } = group;
  const assigned = () => db().assignment.findFirst({ where: { userId: user.id, groupId }, select: { id: true } });
  if (!cycle.clubId) {
    if (user.role !== 'admin' && !(await assigned())) throw refuse();
    return { ...rest, clubId: null, clubStatus: null, epoch: 0, canModerate: user.role === 'admin' };
  }
  const member = await db().club.findFirst({ where: { id: cycle.clubId, ...myClub(user.id) }, select: { id: true } });
  const isHost = cycle.club!.hostId === user.id;
  if (!member || (!isHost && !(await assigned()))) throw refuse();
  return { ...rest, clubId: cycle.clubId, clubStatus: cycle.club!.status, epoch: cycle.club!.realtimeEpoch, canModerate: isHost };
}
