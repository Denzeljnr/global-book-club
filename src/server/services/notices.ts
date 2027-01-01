import { db } from '../db';
import { notFound } from '../errors';

export const resetNotices = (userId: string) =>
  db().adminResetNotice.findMany({
    where: { userId, dismissedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, createdAt: true },
  });

export async function dismissResetNotice(userId: string, noticeId: string) {
  const changed = await db().adminResetNotice.updateMany({
    where: { id: noticeId, userId, dismissedAt: null },
    data: { dismissedAt: new Date() },
  });
  if (!changed.count) throw notFound('That notice');
}
