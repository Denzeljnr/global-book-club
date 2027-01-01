import { db } from '../db';
import { ensureCycleIsCurrent } from './cycles';
import { ensureAssigned, getPreferences } from './onboarding';
import { availability } from './reading';
import { unreadCount, wasMentioned } from './chat';
import { logError } from '../log';
import { myClub, visibleAssignments } from './access';
import { ensureClubReads } from './club-reads';

const bookCard = {
  id: true, title: true, author: true, coverImage: true, coverColour: true, description: true, externalUrl: true,
  readInApp: true, allowDownload: true, rightsBasis: true, file: { select: { fileType: true } },
} as const;

export async function getDashboard(userId: string) {
  // A problem starting the next cycle must not hide the dashboard.
  try {
    await ensureCycleIsCurrent();
    await ensureAssigned(userId);
    await ensureMyClubReads(userId);
  } catch (error) {
    logError('cycle check', error);
  }
  const [user, cycle, preferences, assignments, ratings, progress] = await Promise.all([
    db().user.findUniqueOrThrow({ where: { id: userId }, select: { inGeneralClub: true } }),
    db().cycle.findFirst({ where: { status: 'active', clubId: null }, select: { id: true, label: true, endsAt: true } }),
    getPreferences(userId),
    db().assignment.findMany({
      where: visibleAssignments(userId),
      orderBy: { cycle: { startsAt: 'desc' } },
      select: {
        cycleId: true, groupId: true,
        cycle: { select: { label: true, status: true, clubId: true, endsAt: true } },
        group: { select: { name: true, _count: { select: { assignments: true } } } },
        book: { select: bookCard },
      },
    }),
    db().rating.findMany({ where: { userId }, select: { bookId: true, stars: true } }),
    db().readingProgress.findMany({ where: { userId }, select: { bookId: true, percent: true } }),
  ]);
  const stars = new Map(ratings.map((r) => [r.bookId, r.stars]));
  const percent = new Map(progress.map((p) => [p.bookId, p.percent]));
  const describe = async (a: (typeof assignments)[number]) => ({
    groupId: a.groupId,
    groupName: a.group.name,
    clubId: a.cycle.clubId,
    clubName: a.cycle.clubId ? a.cycle.label : null,
    endsAt: a.cycle.endsAt,
    readers: a.group._count.assignments,
    book: { ...a.book, ...availability(a.book) },
    percent: percent.get(a.book.id) ?? 0,
    unread: await unreadCount(userId, a.groupId),
    mentioned: await wasMentioned(userId, a.groupId),
  });
  const active = assignments.filter((a) => a.cycle.status === 'active');
  const general = active.find((a) => !a.cycle.clubId);
  return {
    cycle,
    preferences,
    inGeneralClub: user.inGeneralClub,
    current: general ? await describe(general) : null,
    clubReads: await Promise.all(active.filter((a) => a.cycle.clubId).map(describe)),
    history: await Promise.all(
      assignments
        .filter((a) => a.cycle.status === 'archived')
        .map(async (a) => ({
          cycleLabel: a.cycle.label,
          groupId: a.groupId,
          book: { ...a.book, ...availability(a.book) },
          stars: stars.get(a.book.id) ?? null,
          mentioned: await wasMentioned(userId, a.groupId),
        })),
    ),
  };
}

export async function ensureMyClubReads(userId: string) {
  const clubs = await db().club.findMany({ where: myClub(userId), select: { id: true } });
  if (clubs.length) await ensureClubReads(new Date(), clubs.map((c) => c.id));
}

export async function listDiscussions(userId: string) {
  const rows = await db().assignment.findMany({
    where: visibleAssignments(userId),
    orderBy: { cycle: { startsAt: 'desc' } },
    select: {
      groupId: true,
      cycle: { select: { label: true } },
      group: { select: { name: true, archivedAt: true } },
      book: { select: { title: true, author: true, coverImage: true } },
    },
  });
  return Promise.all(
    rows.map(async (row) => ({
      groupId: row.groupId,
      name: row.group.name,
      archived: row.group.archivedAt !== null,
      cycleLabel: row.cycle.label,
      book: row.book,
      unread: row.group.archivedAt ? 0 : await unreadCount(userId, row.groupId),
      mentioned: await wasMentioned(userId, row.groupId),
    })),
  );
}
