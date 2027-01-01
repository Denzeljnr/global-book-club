import { db } from '../db';
import { ensureCycleIsCurrent } from './cycles';
import { ensureAssigned, getPreferences } from './onboarding';
import { availability } from './reading';
import { unreadCount, wasMentioned } from './chat';
import { logError } from '../log';

const bookCard = {
  id: true, title: true, author: true, coverImage: true, description: true, externalUrl: true,
  readInApp: true, allowDownload: true, rightsBasis: true, file: { select: { fileType: true } },
} as const;

export async function getDashboard(userId: string) {
  // A problem starting the next cycle must not hide the dashboard.
  try {
    await ensureCycleIsCurrent();
    await ensureAssigned(userId);
  } catch (error) {
    logError('cycle check', error);
  }
  const [cycle, preferences, assignments, ratings, progress] = await Promise.all([
    db().cycle.findFirst({ where: { status: 'active' }, select: { id: true, label: true, endsAt: true } }),
    getPreferences(userId),
    db().assignment.findMany({
      where: { userId },
      orderBy: { cycle: { startsAt: 'desc' } },
      select: {
        cycleId: true, groupId: true,
        cycle: { select: { label: true, status: true } },
        group: { select: { name: true, _count: { select: { assignments: true } } } },
        book: { select: bookCard },
      },
    }),
    db().rating.findMany({ where: { userId }, select: { bookId: true, stars: true } }),
    db().readingProgress.findMany({ where: { userId }, select: { bookId: true, percent: true } }),
  ]);
  const stars = new Map(ratings.map((r) => [r.bookId, r.stars]));
  const percent = new Map(progress.map((p) => [p.bookId, p.percent]));
  const active = assignments.find((a) => a.cycle.status === 'active');
  return {
    cycle,
    preferences,
    current: active
      ? {
          groupId: active.groupId,
          groupName: active.group.name,
          readers: active.group._count.assignments,
          book: { ...active.book, ...availability(active.book) },
          percent: percent.get(active.book.id) ?? 0,
          unread: await unreadCount(userId, active.groupId),
          mentioned: await wasMentioned(userId, active.groupId),
        }
      : null,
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

export async function listDiscussions(userId: string) {
  const rows = await db().assignment.findMany({
    where: { userId },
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
