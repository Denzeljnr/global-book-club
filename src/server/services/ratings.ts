import { db } from '../db';
import { forbidden } from '../errors';
import { visibleAssignments } from './access';

/** Books can be rated once their cycle has ended, and the rating changed later. */
export async function rateBook(userId: string, bookId: string, stars: number) {
  const inHistory = await db().assignment.findFirst({
    where: { AND: [visibleAssignments(userId), { bookId, cycle: { status: 'archived' } }] },
    select: { id: true },
  });
  if (!inHistory) throw forbidden('You can rate books once they are in your history.');
  await db().rating.upsert({
    where: { userId_bookId: { userId, bookId } },
    create: { userId, bookId, stars },
    update: { stars },
  });
}
