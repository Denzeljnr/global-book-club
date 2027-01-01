import type { Metadata } from 'next';
import Link from 'next/link';
import { Countdown } from '@/components/Countdown';
import { Cover } from '@/components/Cover';
import { Page } from '@/components/Page';
import { ReportBook } from '@/components/ReportBook';
import { Stars } from '@/components/Stars';
import { requireUser } from '@/lib/server-user';
import { getDashboard } from '@/server/services/dashboard';
import { getSettings } from '@/server/services/cycles';

export const metadata: Metadata = { title: 'Dashboard' };

type Data = Awaited<ReturnType<typeof getDashboard>>;

function BookActions({ book }: { book: NonNullable<Data['current']>['book'] }) {
  return (
    <>
      {book.canRead ? <Link href={`/read/${book.id}`} className="btn">Read</Link> : null}
      {book.canDownload ? (
        <a href={`/api/books/${book.id}/file`} className="btn btn-quiet" download>Download</a>
      ) : null}
      {!book.canRead && !book.canDownload ? (
        <span className="flex flex-wrap items-center gap-2">
          <strong>Get your own copy</strong>
          {book.externalUrl ? (
            <a href={book.externalUrl} className="linkish" rel="noopener noreferrer" target="_blank">Find this book</a>
          ) : null}
        </span>
      ) : null}
    </>
  );
}

export default async function DashboardPage() {
  const user = await requireUser();
  const data = await getDashboard(user.id);
  const { automaticCycles } = await getSettings();
  const { current, cycle, history, preferences, clubReads, inGeneralClub } = data;
  const book = current?.book;

  return (
    <Page>
      <h1 className="mb-1">Hello, {user.name}</h1>
      {cycle && inGeneralClub ? <p className="hint">The {cycle.label} read</p> : null}

      {current && book ? (
        <section aria-labelledby="current" className="mt-6 grid gap-6 sm:grid-cols-[13rem_1fr]">
          <div className="shelf mx-auto w-52 self-start sm:mx-0"><Cover book={book} /></div>
          <div className="flex flex-col gap-3">
            <div>
              <h2 id="current">{book.title}</h2>
              <p className="text-lg">{book.author}</p>
            </div>
            <p className="max-w-[65ch]">{book.description}</p>
            {book.canRead ? (
              <div className="max-w-sm">
                <label htmlFor="progress" className="hint">
                  {current.percent ? `${current.percent}% read` : 'Not started yet'}
                </label>
                <progress id="progress" max={100} value={current.percent} className="progress" />
              </div>
            ) : null}
            <div className="flex flex-wrap gap-3">
              <BookActions book={book} />
              <Link href={`/discussion/${current.groupId}`} className="btn btn-quiet">
                Join discussion
                {current.unread ? <span className="rounded-full bg-walnut px-2 text-white">{current.unread} unread</span> : null}
                {current.mentioned ? <span className="mentioned">mentioned you</span> : null}
              </Link>
            </div>
            <ReportBook bookId={book.id} title={book.title} />
            <p className="hint">
              {current.readers === 1 ? 'You are the first in your group.' : `You are reading with ${current.readers - 1} ${current.readers === 2 ? 'other person' : 'others'}.`}
            </p>
            {cycle ? <Countdown endsAt={cycle.endsAt.toISOString()} label={automaticCycles ? 'Your next book arrives' : 'This read ends'} /> : null}
          </div>
        </section>
      ) : !inGeneralClub ? null : (
        <section className="sheet mt-6 max-w-xl">
          <h2>{preferences?.completedAt ? 'You are on the list' : 'No book yet'}</h2>
          <p className="mt-2">
            {!preferences?.completedAt
              ? 'Add your reading preferences to be included in the next read.'
              : cycle
                ? 'There is no book available for you at the moment. The admin needs to add one.'
                : 'Your book will arrive when the next read begins.'}
          </p>
          {!preferences?.completedAt ? <Link href="/profile" className="btn mt-3">Add preferences</Link> : null}
        </section>
      )}

      {clubReads.length || !inGeneralClub ? (
        <section className="section mt-8" aria-labelledby="clubs">
          <h2 id="clubs">In your clubs</h2>
          {clubReads.length ? (
            <ul className="mt-4 grid gap-6 md:grid-cols-2">
              {clubReads.map((read) => (
                <li key={read.groupId} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-4">
                  <div className="self-start"><Cover book={read.book} /></div>
                  <div className="flex flex-col gap-2">
                    <h3>{read.book.title}</h3>
                    <p className="hint">
                      <Link href={`/clubs/${read.clubId}`} className="linkish">{read.clubName}</Link>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <BookActions book={read.book} />
                      <Link href={`/discussion/${read.groupId}`} className="btn btn-quiet">
                        Join discussion
                        {read.unread ? <span className="rounded-full bg-walnut px-2 text-white">{read.unread} unread</span> : null}
                        {read.mentioned ? <span className="mentioned">mentioned you</span> : null}
                      </Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2">Your clubs are not reading anything right now. <Link href="/clubs">See your clubs</Link>.</p>
          )}
        </section>
      ) : null}

      <section className="section mt-10" aria-labelledby="history">
        <h2 id="history">Reading history</h2>
        {history.length ? (
          <ul className="mt-4 grid gap-6 md:grid-cols-2">
            {history.map((entry) => (
              <li key={`${entry.groupId}`} className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-4 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
                <div className="self-start"><Cover book={entry.book} /></div>
                <div>
                  <h3>{entry.book.title}</h3>
                  <p className="hint">{entry.book.author}, {entry.cycleLabel}</p>
                  <Stars bookId={entry.book.id} title={entry.book.title} initial={entry.stars} />
                  <div className="flex flex-wrap items-center gap-x-4">
                    {entry.book.canRead ? <Link href={`/read/${entry.book.id}`} className="linkish">Read again</Link> : null}
                    {entry.book.canDownload ? <a href={`/api/books/${entry.book.id}/file`} className="linkish" download>Download</a> : null}
                    <Link href={`/discussion/${entry.groupId}`} className="linkish">Past discussion</Link>
                    {entry.mentioned ? <span className="mentioned">mentioned you</span> : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2">Books you finish a month with will stand here, ready to rate.</p>
        )}
      </section>

      <section className="section" aria-labelledby="about">
        <h2 id="about">Your profile</h2>
        <p className="mt-2">{user.name}, {user.email}</p>
        {preferences ? <p>Genres: {preferences.genres.map((g) => g.name).join(', ')}</p> : null}
        <Link href="/profile" className="linkish">Edit your profile</Link>
      </section>
    </Page>
  );
}
