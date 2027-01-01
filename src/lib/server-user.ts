import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { SESSION_COOKIE, userFromToken, type SessionUser } from '@/server/auth/session';
import { db } from '@/server/db';

export const currentUser = cache(async (): Promise<SessionUser | null> => {
  return userFromToken((await cookies()).get(SESSION_COOKIE)?.value);
});

/** For pages. API routes do their own checks in `route()`. */
export async function requireUser(options: { withoutPreferences?: boolean } = {}): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.mustChangePassword) redirect('/change-password');
  if (!options.withoutPreferences && user.role === 'member') {
    // The genre questions are only needed by people taking part in the general club.
    const waiting = await db().user.findFirst({
      where: { id: user.id, inGeneralClub: true, NOT: { preference: { is: { completedAt: { not: null } } } } },
      select: { id: true },
    });
    if (waiting) redirect('/onboarding');
  }
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== 'admin') notFound();
  return user;
}
