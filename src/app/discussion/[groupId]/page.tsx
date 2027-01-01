import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { GroupView } from '@/components/chat/GroupView';
import Link from 'next/link';
import { ClubBadge } from '@/components/ClubBadge';
import { SiteHeader } from '@/components/SiteHeader';
import { requireUser } from '@/lib/server-user';
import { db } from '@/server/db';
import { AppError } from '@/server/errors';
import { requireGroup } from '@/server/services/access';

export const metadata: Metadata = { title: 'Discussion' };

export default async function GroupPage({ params }: { params: Promise<{ groupId: string }> }) {
  const user = await requireUser();
  const id = z.uuid().safeParse((await params).groupId);
  if (!id.success) notFound();
  const group = await requireGroup(user, id.data).catch((error) => {
    if (error instanceof AppError) notFound();
    throw error;
  });
  const book = await db().book.findUniqueOrThrow({
    where: { id: group.bookId },
    select: { title: true, author: true, description: true, coverImage: true },
  });
  const club = group.clubId
    ? await db().club.findUnique({ where: { id: group.clubId }, select: { name: true, colour: true, emblem: true } })
    : null;
  return (
    <div className="flex h-dvh flex-col">
      <SiteHeader />
      <main id="main" className="wrap flex min-h-0 flex-1 flex-col py-3">
        <h1 className="mb-2 !text-xl md:sr-only">{group.name}</h1>
        {club ? (
          <p className="mb-2 flex items-center gap-2">
            <ClubBadge club={club} size={28} />
            <Link href={`/clubs/${group.clubId}`} className="linkish">{club.name}</Link>
          </p>
        ) : null}
        <GroupView groupId={group.id} isAdmin={group.canModerate} book={book} />
      </main>
    </div>
  );
}
