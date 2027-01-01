import { plural } from '@/lib/plural';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { Cover } from '@/components/Cover';
import { requireAdmin } from '@/lib/server-user';
import { listBooksForAdmin } from '@/server/services/books';

export const metadata: Metadata = { title: 'Books' };

export default async function BooksPage() {
  await requireAdmin();
  const books = await listBooksForAdmin();
  return (
    <AdminPage title="Books">
      <Link href="/admin/books/new" className="btn mb-4">Add a book</Link>
      <p className="hint mb-2">{books.length} books</p>
      <ul className="grid gap-x-8 md:grid-cols-2">
        {books.map((book) => (
          <li key={book.id} className="grid grid-cols-[3.5rem_1fr] gap-3 border-t border-rule py-3">
            <div className="self-start"><Cover book={book} /></div>
            <div>
              <h2 className="!text-lg">{book.title}</h2>
              <p className="hint">
                {book.author}. {book.genre.name}. {book.file ? book.file.fileType.toUpperCase() : 'No file'}.
                {' '}Assigned {plural(book._count.assignments, 'time')}.
                {book.rating ? ` Rated ${book.rating.average.toFixed(1)} of 5 (${book.rating.count}).` : ' Not rated yet.'}
              </p>
              {!book.isActive ? <p><strong>Inactive</strong></p> : null}
              <div className="flex flex-wrap items-start gap-3">
                <Link href={`/admin/books/${book.id}`} className="linkish">Edit</Link>
                <ActionButton
                  action={`/api/admin/books/${book.id}`}
                  method="PATCH"
                  body={{ isActive: !book.isActive }}
                  label={book.isActive ? 'Deactivate' : 'Activate'}
                  quiet
                />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </AdminPage>
  );
}
