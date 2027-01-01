import { db } from '../db';
import { notFound } from '../errors';
import type { SessionUser } from '../auth/session';

type Viewer = Pick<SessionUser, 'id' | 'role'>;

/** A member may open a book they are or were assigned. Refusals look like "not found". */
export async function requireBookAccess(user: Viewer, bookId: string): Promise<void> {
  if (user.role === 'admin') return;
  const assigned = await db().assignment.findFirst({ where: { userId: user.id, bookId }, select: { id: true } });
  if (!assigned) throw notFound('That book');
}

/** Only members of a group, and admins, may read or join it. */
export async function requireGroup(user: Viewer, groupId: string) {
  const group = await db().group.findUnique({
    where: { id: groupId },
    select: { id: true, name: true, bookId: true, cycleId: true, archivedAt: true },
  });
  if (!group) throw notFound('That discussion');
  if (user.role !== 'admin') {
    const member = await db().assignment.findFirst({ where: { userId: user.id, groupId }, select: { id: true } });
    if (!member) throw notFound('That discussion');
  }
  return group;
}
