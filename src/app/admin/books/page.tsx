import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { GenreCounts } from '@/components/GenreCounts';
import { Cover } from '@/components/Cover';
import { ListFilters } from '@/components/ListFilters';
import { Pager } from '@/components/Pager';
import { oneOf, pageNumber, param, type Params } from '@/lib/list';
import { plural } from '@/lib/plural';
import { searchText } from '@/lib/search-text';
import { requireAdmin } from '@/lib/server-user';
import { activeByGenre, countDrafts } from '@/server/services/book-import';
import { listBooksForAdmin } from '@/server/services/books';
import { listGenres } from '@/server/services/onboarding';
import { BOOK_SORT, findBooks, inOrder } from '@/server/services/search';

export const metadata: Metadata = { title: 'Books' };

export default async function BooksPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const q = await searchText(params);
  const genres = await listGenres();
  const filter = {
    genreId: genres.some((g) => g.id === param(params, 'genre')) ? param(params, 'genre') : '',
    active: oneOf(param(params, 'active'), ['', 'yes', 'no']),
    file: oneOf(param(params, 'file'), ['', 'yes', 'no']),
    kind: oneOf(param(params, 'kind'), ['general', 'club', 'all']),
    sort: oneOf(param(params, 'sort'), BOOK_SORT),
  };
  const [found, counts, draftCount] = await Promise.all([findBooks(q, filter, pageNumber(params)), activeByGenre(), countDrafts()]);
  const books = inOrder(found.rows, await listBooksForAdmin(found.rows.map((r) => r.id)));
  return (
    <AdminPage title="Books">
      <div className="mb-5 flex flex-wrap gap-3">
        <Link href="/admin/books/new" className="btn">Add a book</Link>
        <Link href="/admin/books/import" className="btn btn-quiet">Import many books</Link>
        <Link href="/admin/books/drafts" className="btn btn-quiet">Drafts ({draftCount})</Link>
      </div>
      <GenreCounts genres={counts} />
      <ListFilters
        search="Search by title or author"
        q={q}
        choices={[
          { name: 'genre', label: 'Genre', value: filter.genreId, options: [['', 'Every genre'], ...genres.map((g) => [g.id, g.name] as const)] },
          { name: 'active', label: 'State', value: filter.active, options: [['', 'Active and inactive'], ['yes', 'Active'], ['no', 'Inactive']] },
          { name: 'file', label: 'File', value: filter.file, options: [['', 'With or without'], ['yes', 'Has a file'], ['no', 'No file']] },
          { name: 'kind', label: 'Library', value: filter.kind, options: [['general', 'General club'], ['club', 'Private clubs'], ['all', 'Both']] },
          { name: 'sort', label: 'Sort by', value: filter.sort, options: [['title', 'Title'], ['newest', 'Newest first'], ['author', 'Author']] },
        ]}
      />
      <Pager total={found.total} page={found.page} params={params} noun="book" />
      {!books.length ? <p>No book matches. Try part of the title or author, or clear the filters.</p> : null}
      <ul className="grid gap-x-8 md:grid-cols-2">
        {books.map((book) => (
          <li key={book.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 border-t border-rule py-3">
            <div className="self-start"><Cover book={book} /></div>
            <div>
              <h2 className="!text-lg [overflow-wrap:anywhere]">{book.title}</h2>
              <p className="hint">
                {book.author}. {book.genre.name}. {book.file ? book.file.fileType.toUpperCase() : 'No file'}.
                {book.club ? ` Private club: ${book.club.name}.` : ` Assigned ${plural(book._count.assignments, 'time')}.`}
                {book.club ? '' : book.rating ? ` Rated ${book.rating.average.toFixed(1)} of 5 (${book.rating.count}).` : ' Not rated yet.'}
              </p>
              {!book.isActive ? <p><strong>{book.isDraft ? 'Draft' : 'Inactive'}</strong></p> : null}
              {book.club ? null : (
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
              )}
            </div>
          </li>
        ))}
      </ul>
    </AdminPage>
  );
}
