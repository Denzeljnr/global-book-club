import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Page } from '@/components/Page';
import { Reader } from '@/components/reader/Reader';
import { requireUser } from '@/lib/server-user';
import { db } from '@/server/db';
import { requireGroup, visibleAssignments } from '@/server/services/access';
import { AppError } from '@/server/errors';
import { openReader } from '@/server/services/reading';
import { passageLink } from '@/server/services/passages';

export const metadata: Metadata = { title: 'Reading' };

export default async function ReadPage({
  params,
  searchParams,
}: {
  params: Promise<{ bookId: string }>;
  searchParams: Promise<{ passage?: string }>;
}) {
  const user = await requireUser();
  const id = z.uuid().safeParse((await params).bookId);
  if (!id.success) notFound();
  let reader;
  try {
    reader = await openReader(user, id.data);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    if (error instanceof AppError) {
      return (
        <Page narrow>
          <h1>Not available to read here</h1>
          <p className="my-4">{error.message}</p>
          <Link href="/dashboard" className="btn">Back to your dashboard</Link>
        </Page>
      );
    }
    throw error;
  }
  const message = z.uuid().safeParse((await searchParams).passage);
  // Only a passage of this book, from a chat the viewer belongs to, is followed.
  const linked = message.success ? await passageLink(user, message.data, id.data) : null;
  const assignment = linked ?? await db().assignment.findFirst({
    where: { ...visibleAssignments(user.id), bookId: id.data },
    orderBy: { createdAt: 'desc' },
    select: { groupId: true },
  });
  const group = assignment ? await requireGroup(user, assignment.groupId) : null;
  return (
    <Reader
      bookId={reader.book.id}
      title={reader.book.title}
      fileType={reader.fileType}
      chapters={reader.chapters}
      initialPosition={reader.progress?.position ?? null}
      group={group ? { id: group.id, isAdmin: group.canModerate } : null}
      visit={linked?.quote ?? null}
    />
  );
}
