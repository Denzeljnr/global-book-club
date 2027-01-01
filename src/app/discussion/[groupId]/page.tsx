import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { GroupView } from '@/components/chat/GroupView';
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
  return (
    <div className="flex h-dvh flex-col">
      <SiteHeader />
      <main id="main" className="wrap flex min-h-0 flex-1 flex-col py-3">
        <h1 className="mb-2 !text-xl md:sr-only">{group.name}</h1>
        <GroupView groupId={group.id} isAdmin={user.role === 'admin'} book={book} />
      </main>
    </div>
  );
}
