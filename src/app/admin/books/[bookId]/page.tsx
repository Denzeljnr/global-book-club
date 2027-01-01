import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { db } from '@/server/db';
import { getBookForAdmin } from '@/server/services/books';
import { listGenres } from '@/server/services/onboarding';
import { BookForm } from '../BookForm';

export const metadata: Metadata = { title: 'Edit book' };

export default async function EditBookPage({ params }: { params: Promise<{ bookId: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).bookId);
  if (!id.success || !(await db().book.findUnique({ where: { id: id.data }, select: { id: true } }))) notFound();
  const [book, genres] = await Promise.all([getBookForAdmin(id.data), listGenres()]);
  return (
    <AdminPage title={book.title}>
      <p className="mb-4">
        {book.file
          ? `Current file: ${book.file.filename} (${book.file.fileType.toUpperCase()}, ${Math.ceil(book.file.size / 1024)} KB, ${book._count.chapters} chapters). Choosing a new file replaces it.`
          : 'No file yet.'}
        {book.file && book.rightsBasis !== 'no_file' ? (
          <>
            {' '}
            {book.readInApp ? <Link href={`/read/${book.id}`}>Open in the reader</Link> : null}
          </>
        ) : null}
      </p>
      <BookForm
        key={book.file?.filename ?? 'none'}
        genres={genres}
        initial={{
          id: book.id, title: book.title, author: book.author, genreId: book.genreId, description: book.description,
          coverUrl: book.coverImage?.startsWith('https://') ? book.coverImage : '', externalUrl: book.externalUrl ?? '', coverImage: book.coverImage, slug: book.slug,
          readInApp: book.readInApp, allowDownload: book.allowDownload, rightsBasis: book.rightsBasis,
          rightsNote: book.rightsNote ?? '',
        }}
      />
      <div className="section mt-8">
        {book._count.assignments ? (
          <p>Members have been assigned this book, so it can be deactivated from the book list but not deleted.</p>
        ) : (
          <ActionButton
            action={`/api/admin/books/${book.id}`}
            method="DELETE"
            label="Delete book"
            confirm="Delete this book and its file permanently?"
            goTo="/admin/books"
            danger
          />
        )}
      </div>
    </AdminPage>
  );
}
