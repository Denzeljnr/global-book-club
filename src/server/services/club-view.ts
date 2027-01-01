// What a club's page shows. Nothing is gathered until membership has been checked.
import { db } from '../db';
import { env } from '../env';
import { requireClub } from './access';
import { choosableBooks, clubBytes, ensureClubReads } from './club-reads';
import { availability } from './reading';
import { unreadCount, wasMentioned } from './chat';
import { limitsFor } from '@/lib/clubs';
import { logError } from '../log';

export async function getClubPage(userId: string, clubId: string) {
  await requireClub(userId, clubId);
  await ensureClubReads(new Date(), [clubId]).catch((error) => logError('club reads', error));
  const { isHost, ...club } = await requireClub(userId, clubId);
  const [cycles, members, memberCount] = await Promise.all([
    db().cycle.findMany({
      where: { clubId },
      orderBy: { startsAt: 'desc' },
      take: 30,
      select: {
        id: true, status: true, startsAt: true, endsAt: true,
        groups: {
          take: 1,
          select: {
            id: true,
            assignments: { where: { userId }, select: { id: true } },
            book: {
              select: {
                id: true, title: true, author: true, coverImage: true, coverColour: true, description: true, readInApp: true,
                allowDownload: true, rightsBasis: true, hiddenAt: true, file: { select: { fileType: true } },
              },
            },
          },
        },
      },
    }),
    db().user.findMany({
      where: { clubs: { some: { clubId, status: 'active' } } },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, clubs: { where: { clubId }, select: { joinedAt: true } } },
    }),
    db().clubMember.count({ where: { clubId, status: 'active' } }),
  ]);

  const reads = await Promise.all(
    cycles.flatMap((cycle) => {
      const group = cycle.groups[0];
      if (!group) return [];
      const { hiddenAt, ...book } = group.book;
      const mine = group.assignments.length > 0;
      const open = mine && !hiddenAt;
      return [
        (async () => ({
          active: cycle.status === 'active',
          startsAt: cycle.startsAt,
          endsAt: cycle.endsAt,
          hidden: hiddenAt !== null,
          groupId: mine || isHost ? group.id : null,
          book: { ...book, ...(open ? availability(book) : { canRead: false, canDownload: false }) },
          unread: mine && cycle.status === 'active' ? await unreadCount(userId, group.id) : 0,
          mentioned: mine ? await wasMentioned(userId, group.id) : false,
        }))(),
      ];
    }),
  );

  const host = isHost
    ? {
        invite: club.inviteCode ? `${new URL(env().APP_URL).origin}/join/${club.inviteCode}` : null,
        choices: await choosableBooks(clubId),
        books: await db().book.findMany({
          where: { clubId, removedAt: null },
          orderBy: { title: 'asc' },
          select: { id: true, title: true, author: true, isActive: true, hiddenAt: true, coverImage: true, createdAt: true, _count: { select: { groups: true } } },
        }),
        removed: await db().user.findMany({
          where: { clubs: { some: { clubId, status: 'removed' } } },
          select: { id: true, name: true },
        }),
        genres: await db().genre.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
        warnings: await db().hostWarning.findMany({ where: { clubId }, orderBy: { createdAt: 'desc' }, take: 10 }),
        limits: limitsFor(club),
        usedBytes: await clubBytes(clubId),
      }
    : null;

  return {
    club: {
      id: club.id, name: club.name, description: club.description, colour: club.colour, emblem: club.emblem,
      status: club.status, reason: club.reason, hostId: club.hostId,
    },
    isHost,
    memberCount,
    members: members.map(({ clubs, ...member }) => ({ ...member, joinedAt: clubs[0]!.joinedAt })),
    current: reads.find((r) => r.active) ?? null,
    history: reads.filter((r) => !r.active),
    host,
  };
}
