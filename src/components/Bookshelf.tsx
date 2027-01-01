'use client';

import Link from 'next/link';
import { useState } from 'react';
import { spineStyle } from '@/lib/spine';
import { Cover } from './Cover';
import { Stars } from './Stars';

export type ShelfBook = {
  key: string;
  bookId: string;
  title: string;
  coverImage: string | null;
  coverColour: string | null;
  note: string;
  stars: number | null;
  /** Null when this reader was not given the book. */
  groupId: string | null;
  canRead: boolean;
  canDownload: boolean;
  mentioned: boolean;
};

/** Finished books as spines on a shelf; choosing one takes it down. */
export function Bookshelf({ books, empty }: { books: ShelfBook[]; empty: string }) {
  // The most recently finished book is already off the shelf.
  const [chosen, setChosen] = useState(books[0]?.key);
  const book = books.find((b) => b.key === chosen) ?? books[0];
  return (
    <div className="mt-4">
      <ul className="bookshelf" aria-label="Finished books">
        {books.map((b) => (
          <li key={b.key}>
            <button type="button" className="spine" style={spineStyle(b.title, b)} aria-pressed={b.key === book!.key} title={b.title} onClick={() => setChosen(b.key)}>
              {b.title}
            </button>
          </li>
        ))}
        {books.length < 3 ? <li aria-hidden="true"><div className="bookend" /></li> : null}
        <li aria-hidden="true" className="bookshelf-rest" />
      </ul>
      {book ? (
        <div className="mt-5 grid grid-cols-[4.25rem_minmax(0,1fr)] gap-3 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:gap-4" aria-live="polite">
          <div className="self-start"><Cover book={book} /></div>
          <div>
            <h3>{book.title}</h3>
            <p className="hint">{book.note}</p>
            {book.groupId ? (
              <>
                <Stars key={book.bookId} bookId={book.bookId} title={book.title} initial={book.stars} />
                <div className="flex flex-wrap items-center gap-x-4">
                  {book.canRead ? <Link href={`/read/${book.bookId}`} className="linkish">Read again</Link> : null}
                  {book.canDownload ? <a href={`/api/books/${book.bookId}/file`} className="linkish" download>Download</a> : null}
                  <Link href={`/discussion/${book.groupId}`} className="linkish">Past discussion</Link>
                  {book.mentioned ? <span className="mentioned">mentioned you</span> : null}
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : (
        <p className="mt-3">{empty}</p>
      )}
    </div>
  );
}
