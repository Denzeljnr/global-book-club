import { z } from 'zod';
import { db } from '../db';
import { badRequest, forbidden, notFound } from '../errors';
import { audit } from './audit';
import { createResetLink } from './accounts';
import { getSettings } from './cycles';
import { pauseClubsWithoutHost } from './clubs';
import { storageUse } from './books';

export const LOW_GENRE_THRESHOLD = 3;

export async function overview() {
  const [members, activeGroups, cycle, messageReports, genres, settings, bookReports, storage, applications] = await Promise.all([
    db().user.count({ where: { role: 'member' } }),
    db().group.count({ where: { archivedAt: null, cycle: { clubId: null } } }),
    db().cycle.findFirst({ where: { status: 'active', clubId: null }, select: { id: true, label: true, endsAt: true, startsAt: true } }),
    db().messageReport.count({ where: { status: 'open' } }),
    db().genre.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, _count: { select: { books: { where: { isActive: true, clubId: null } } } } },
    }),
    getSettings(),
    db().bookReport.count({ where: { status: 'open' } }),
    storageUse(),
    db().club.count({ where: { status: 'pending' } }),
  ]);
  return {
    members,
    activeGroups,
    cycle,
    openReports: messageReports + bookReports,
    storage,
    applications,
    settings,
    genres: genres.map((g) => ({ id: g.id, name: g.name, books: g._count.books, low: g._count.books < LOW_GENRE_THRESHOLD })),
  };
}

export function searchMembers(query: string) {
  return db().user.findMany({
    where: query
      ? { OR: [{ name: { contains: query, mode: 'insensitive' } }, { email: { contains: query.toLowerCase() } }] }
      : {},
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: { id: true, name: true, email: true, role: true, suspendedAt: true, createdAt: true },
  });
}

export async function getMember(userId: string) {
  const member = await db().user.findUnique({
    where: { id: userId },
    select: {
      id: true, name: true, email: true, role: true, suspendedAt: true, createdAt: true,
      preference: { select: { readingFrequency: true, format: true, favourites: true, genres: { select: { name: true } } } },
      assignments: {
        // Private clubs are not shown to the admin.
        where: { cycle: { clubId: null } },
        orderBy: { createdAt: 'desc' },
        select: { groupId: true, cycle: { select: { label: true } }, book: { select: { title: true } } },
      },
    },
  });
  if (!member) throw notFound('That member');
  return member;
}

export async function setSuspended(adminId: string, userId: string, suspended: boolean) {
  const user = await db().user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user) throw notFound('That member');
  if (user.role === 'admin') throw forbidden('The admin account cannot be suspended.');
  // A new token version means old sessions stay signed out after the account is restored.
  await db().user.update({
    where: { id: userId },
    data: suspended ? { suspendedAt: new Date(), tokenVersion: { increment: 1 } } : { suspendedAt: null },
  });
  if (suspended) await pauseClubsWithoutHost(userId);
  await audit(adminId, suspended ? 'member.suspend' : 'member.restore', userId);
}

export const resetLinkSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason of at least 3 characters.').max(500),
  confirm: z.literal(true, { message: 'Confirm that you want to create the link.' }),
});

/** The link lets its holder into the account, so each one needs a reason and the member is told. */
export async function adminResetLink(adminId: string, userId: string, reason: string) {
  const user = await db().user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user) throw notFound('That member');
  if (user.role === 'admin') throw badRequest('Change the admin password from the Profile page.');
  // Recorded together with the link, so there is never one without the other.
  return createResetLink(userId, async (tx) => {
    await audit(adminId, 'member.reset_link', userId, tx, reason);
    await tx.adminResetNotice.create({ data: { userId } });
  });
}

export function listGroups() {
  return db().group.findMany({
    where: { cycle: { clubId: null } },
    orderBy: [{ archivedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
    take: 200,
    select: {
      id: true, name: true, archivedAt: true,
      cycle: { select: { label: true } },
      _count: { select: { assignments: true, messages: true } },
    },
  });
}

export function groupMembers(groupId: string) {
  return db().user.findMany({
    where: { assignments: { some: { groupId } } },
    orderBy: { name: 'asc' },
    select: { id: true, name: true },
  });
}

/** For private clubs the owner sees only the reported message: its text, sender, time and reason. */
export async function listReports() {
  const reports = await db().messageReport.findMany({
    where: { status: 'open' },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, reason: true, createdAt: true,
      reporter: { select: { name: true } },
      message: {
        select: {
          id: true, content: true, groupId: true, createdAt: true, deletedAt: true,
          quote: { select: { text: true } },
          user: { select: { name: true } },
          group: { select: { name: true, cycle: { select: { club: { select: { name: true } } } } } },
        },
      },
    },
  });
  return reports.map(({ message: { group, quote, groupId, ...message }, ...report }) => {
    const club = group.cycle.club;
    return {
      ...report,
      message: {
        ...message,
        club: club?.name ?? null,
        group: club ? null : { id: groupId, name: group.name },
        quote: club ? null : quote,
      },
    };
  });
}

export async function dismissReport(adminId: string, reportId: string) {
  const report = await db().messageReport.findUnique({ where: { id: reportId }, select: { messageId: true } });
  const result = await db().messageReport.updateMany({
    where: { id: reportId, status: 'open' },
    data: { status: 'dismissed' },
  });
  if (!result.count) throw notFound('That report');
  // A message already deleted was kept only for this review.
  const stillOpen = await db().messageReport.count({ where: { messageId: report!.messageId, status: 'open' } });
  if (!stillOpen) await db().message.updateMany({ where: { id: report!.messageId, deletedAt: { not: null } }, data: { content: '' } });
  await audit(adminId, 'report.dismiss', reportId);
}

export async function updateSettings(adminId: string, values: { automaticCycles?: boolean; maxGroupSize?: number; autoApproveClubs?: boolean }) {
  await getSettings();
  await db().appSetting.update({ where: { id: 1 }, data: values });
  await audit(adminId, 'settings.update', JSON.stringify(values));
}
