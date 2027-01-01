import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Page } from '@/components/Page';
import { requireUser } from '@/lib/server-user';
import { AppError } from '@/server/errors';
import { hostBook } from '@/server/services/club-reads';
import { listGenres } from '@/server/services/onboarding';
import { EditBookForm } from './EditBookForm';

export const metadata: Metadata = { title: 'Edit club book' };

export default async function EditClubBookPage({ params }: { params: Promise<{ clubId: string; bookId: string }> }) {
  const user = await requireUser();
  const ids = z.object({ clubId: z.uuid(), bookId: z.uuid() }).safeParse(await params);
  if (!ids.success) notFound();
  const { clubId, bookId } = ids.data;
  const book = await hostBook(user.id, clubId, bookId).catch((error) => {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  });
  return (
    <Page>
      <Link href={`/clubs/${clubId}`} className="linkish">Back to the club</Link>
      <h1 className="mt-2 mb-5 [overflow-wrap:anywhere]">Edit {book.title}</h1>
      <EditBookForm clubId={clubId} book={book} genres={await listGenres()} />
    </Page>
  );
}
