import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ActionButton } from '@/components/ActionButton';
import { ClubBadge } from '@/components/ClubBadge';
import { Cover } from '@/components/Cover';
import { ApiForm, Field } from '@/components/Form';
import { Page } from '@/components/Page';
import { ReportBook } from '@/components/ReportBook';
import { Bookshelf } from '@/components/Bookshelf';
import { NewBook } from '@/components/NewBook';
import { ListFilters } from '@/components/ListFilters';
import { Pager } from '@/components/Pager';
import { matches, oneOf, pageNumber, param, slicePage, type Params } from '@/lib/list';
import { searchText } from '@/lib/search-text';
import { CLUB_COLOURS, CLUB_EMBLEMS } from '@/lib/clubs';
import { plural } from '@/lib/plural';
import { requireUser } from '@/lib/server-user';
import { db } from '@/server/db';
import { AppError } from '@/server/errors';
import { getClubPage } from '@/server/services/club-view';
import { Invite } from './Invite';
import { UploadForm } from './UploadForm';

export const metadata: Metadata = { title: 'Club' };

const date = (value: Date) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(value);
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

export default async function ClubPage({ params, searchParams }: { params: Promise<{ clubId: string }>; searchParams: Promise<Params> }) {
  const user = await requireUser();
  const id = z.uuid().safeParse((await params).clubId);
  if (!id.success) notFound();
  const data = await getClubPage(user.id, id.data).catch((error) => {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  });
  const { club, current, history, host, members } = data;
  const url = `/api/clubs/${club.id}`;
  const stars = new Map(
    (await db().rating.findMany({ where: { userId: user.id }, select: { bookId: true, stars: true } })).map((r) => [r.bookId, r.stars]),
  );
  const today = new Date().toISOString().slice(0, 10);

  // Hosts can search their own members and books. The lists were gathered for this club only.
  const query = await searchParams;
  const mq = host ? await searchText(query, 'm') : '';
  const bq = host ? await searchText(query, 'b') : '';
  const msort = oneOf(param(query, 'msort'), ['name', 'newest']);
  const bsort = oneOf(param(query, 'bsort'), ['title', 'newest']);
  const found = members.filter((m) => matches(mq, m.name));
  if (msort === 'newest') found.sort((a, b) => b.joinedAt.getTime() - a.joinedAt.getTime());
  const people = host ? slicePage(found, pageNumber(query, 'm')) : { rows: members, total: members.length, page: 1 };
  const uploads = (host?.books ?? []).filter((b) => matches(bq, b.title, b.author));
  if (bsort === 'newest') uploads.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const shelf = slicePage(uploads, pageNumber(query, 'b'));

  return (
    <Page>
      <header className="club-header" style={{ borderColor: club.colour }}>
        <ClubBadge club={club} size={56} />
        <div className="min-w-0">
          <h1 className="[overflow-wrap:anywhere]">{club.name}</h1>
          <p className="hint">{plural(data.memberCount, 'member')}{data.isHost ? ', you are the Host' : ''}</p>
        </div>
      </header>
      <p className="my-3 max-w-[65ch] [overflow-wrap:anywhere]">{club.description}</p>
      {club.status === 'pending' ? <p className="notice max-w-2xl">Your club is waiting for the site owner to approve it.</p> : null}
      {club.status === 'paused' ? (
        <p className="notice max-w-2xl">This club is paused. You can still read, but not post, upload or invite. {club.reason}</p>
      ) : null}
      {host?.warnings.length ? (
        <div className="notice notice-error max-w-2xl" role="region" aria-label="Warnings from the site owner">
          <h2 className="!text-lg">From the site owner</h2>
          <ul>{host.warnings.map((w) => <li key={w.id}>{date(w.createdAt)}: {w.message}</li>)}</ul>
        </div>
      ) : null}

      <section className="section mt-4" aria-labelledby="now">
        <h2 id="now">Now reading</h2>
        {current ? (
          <div className="mt-3 grid gap-5 sm:grid-cols-[9rem_1fr]">
            <div className="shelf w-36 self-start">
              {current.groupId ? (
                <NewBook id={current.groupId} title={current.book.title}><Cover book={current.book} /></NewBook>
              ) : (
                <Cover book={current.book} />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <h3>{current.book.title}</h3>
              <p>{current.book.author}</p>
              <p className="hint">
                {current.startsAt > new Date() ? `Starts on ${date(current.startsAt)}` : `Until ${date(current.endsAt)}`}
              </p>
              {current.hidden ? <p className="notice">This book is hidden while the site owner reviews a report.</p> : null}
              <div className="flex flex-wrap gap-3">
                {current.book.canRead ? <Link href={`/read/${current.book.id}`} className="btn">Read</Link> : null}
                {current.book.canDownload ? <a href={`/api/books/${current.book.id}/file`} className="btn btn-quiet" download>Download</a> : null}
                {current.groupId && current.startsAt <= new Date() ? (
                  <Link href={`/discussion/${current.groupId}`} className="btn btn-quiet">
                    Join discussion
                    {current.unread ? <span className="badge">{current.unread} unread</span> : null}
                    {current.mentioned ? <span className="mentioned">mentioned you</span> : null}
                  </Link>
                ) : null}
              </div>
              {current.book.canRead || current.book.canDownload ? <ReportBook bookId={current.book.id} title={current.book.title} /> : null}
              {host ? (
                <ActionButton action={url} body={{ action: 'end_read' }} label="End this read" confirm="End the read? The chat becomes read-only." quiet />
              ) : null}
            </div>
          </div>
        ) : host && club.status === 'active' ? (
          <div className="mt-3 max-w-md">
            <ApiForm action={url} submit="Start the read" extra={{ action: 'start_read' }}>
              <div className="field">
                <label htmlFor="bookId">Book for everyone</label>
                <select id="bookId" name="bookId" className="input">
                  {host.choices.map((b) => (
                    <option key={b.id} value={b.id}>{b.title}, {b.author}{b.clubId ? ' (your upload)' : ''}</option>
                  ))}
                </select>
              </div>
              <Field label="Starts" name="startsOn" type="date" required min={today} defaultValue={today} />
              <Field label="Ends" name="endsOn" type="date" required min={today} />
            </ApiForm>
          </div>
        ) : (
          <p className="mt-2">No book at the moment. The Host chooses the next one.</p>
        )}
      </section>

      <section className="section" aria-labelledby="past">
        <h2 id="past">Club history</h2>
        <Bookshelf
          empty="This club's shelf is empty so far. Each book you finish together will stand here."
          books={history.map((read) => ({
            key: `${read.book.id}-${read.startsAt.getTime()}`,
            bookId: read.book.id,
            title: read.book.title,
            coverImage: read.book.coverImage,
            coverColour: read.book.coverColour,
            note: `${read.book.author}, finished ${date(read.endsAt)}`,
            stars: stars.get(read.book.id) ?? null,
            groupId: read.groupId,
            canRead: read.book.canRead,
            canDownload: false,
            mentioned: read.mentioned,
          }))}
        />
      </section>

      {host ? (
        <>
          <section className="section" aria-labelledby="invite-heading">
            <h2 id="invite-heading">Invite people</h2>
            {club.status !== 'active' ? (
              <p className="mt-2">Invitations open when the club is active.</p>
            ) : (
              <div className="mt-3 flex max-w-md flex-col gap-3">
                {host.invite ? <Invite link={host.invite} name={club.name} /> : <p>Invitations are switched off.</p>}
                <ActionButton action={url} body={{ action: 'invite' }} label={host.invite ? 'Make a new link' : 'Switch invitations on'} confirm={host.invite ? 'Make a new link? The old one stops working.' : undefined} quiet />
                {host.invite ? <ActionButton action={url} body={{ action: 'invite_off' }} label="Switch invitations off" quiet /> : null}
              </div>
            )}
          </section>

          <section className="section" aria-labelledby="books-heading">
            <h2 id="books-heading">Your uploaded books</h2>
            <p className="hint">
              {mb(host.usedBytes)} of {host.limits.storageMb} MB used
              {host.limits.books !== null ? `, ${host.books.length} of ${host.limits.books} books` : ''}. The starter library does not count.
            </p>
            {host.books.length ? (
              <div className="mt-3 max-w-2xl">
                <ListFilters prefix="b" search="Search your books" q={bq} choices={[{ name: 'sort', label: 'Sort books by', value: bsort, options: [['title', 'Title'], ['newest', 'Newest first']] }]} />
                <Pager total={shelf.total} page={shelf.page} params={query} prefix="b" noun="book" />
                {!shelf.total ? <p>No book matches. Try part of the title or author.</p> : null}
              </div>
            ) : null}
            <ul className="mt-2 max-w-2xl divide-y divide-rule">
              {shelf.rows.map((book) => (
                <li key={book.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="w-10 flex-none"><Cover book={book} /></span>
                    <span className="[overflow-wrap:anywhere]">
                      <strong>{book.title}</strong>, {book.author}
                      {book.hiddenAt ? ' (hidden for review)' : book.isActive ? '' : ' (withdrawn)'}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-start gap-2">
                  <Link href={`/clubs/${club.id}/books/${book.id}`} className="linkish">Edit<span className="sr-only"> {book.title}</span></Link>
                  {book.isActive ? (
                    <ActionButton action={url} body={{ action: 'remove_book', bookId: book.id }} label={book._count.groups ? 'Withdraw' : 'Delete'} confirm={`${book._count.groups ? 'Withdraw' : 'Delete'} “${book.title}”?`} quiet />
                  ) : null}
                  </span>
                </li>
              ))}
            </ul>
            {club.status === 'active' ? (
              <details className="mt-2 max-w-md">
                <summary className="linkish">Upload a book</summary>
                <div className="mt-3"><UploadForm clubId={club.id} genres={host.genres} /></div>
              </details>
            ) : null}
          </section>
        </>
      ) : null}

      <section className="section" aria-labelledby="members-heading">
        <h2 id="members-heading">Members</h2>
        {host ? (
          <div className="mt-3 max-w-2xl">
            <ListFilters prefix="m" search="Search members" q={mq} choices={[{ name: 'sort', label: 'Sort members by', value: msort, options: [['name', 'Name'], ['newest', 'Newest first']] }]} />
            <Pager total={people.total} page={people.page} params={query} prefix="m" noun="member" />
            {!people.total ? <p>No member matches. Try a shorter part of the name.</p> : null}
          </div>
        ) : null}
        <ul className="mt-2 max-w-2xl divide-y divide-rule">
          {people.rows.map((member) => (
            <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="[overflow-wrap:anywhere]">{member.name}{member.id === club.hostId ? ' (Host)' : ''}</span>
              {host && member.id !== user.id ? (
                <span className="flex flex-wrap items-start gap-2">
                  <ActionButton action={url} body={{ action: 'hand_over', userId: member.id }} label="Make Host" confirm={`Hand the club to ${member.name}? You stay as a member.`} quiet />
                  <ActionButton action={url} body={{ action: 'remove', userId: member.id }} label="Remove" confirm={`Remove ${member.name} from the club?`} danger />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {host?.removed.length ? (
          <>
            <h3 className="mt-3">Removed</h3>
            <ul className="max-w-2xl divide-y divide-rule">
              {host.removed.map((person) => (
                <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{person.name}</span>
                  <ActionButton action={url} body={{ action: 'allow', userId: person.id }} label="Allow back" quiet />
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {!data.isHost ? (
          <div className="mt-4">
            <ActionButton action={url} body={{ action: 'leave' }} label="Leave this club" confirm="Leave? You will lose access to its books and chats." goTo="/clubs" quiet />
          </div>
        ) : null}
      </section>

      {host ? (
        <section className="section" aria-labelledby="edit-heading">
          <h2 id="edit-heading">Club details</h2>
          <details className="mt-2 max-w-md">
            <summary className="linkish">Change name, description or look</summary>
            <div className="mt-3">
              <ApiForm action={url} method="PATCH" submit="Save club">
                <Field label="Club name" name="name" defaultValue={club.name} required maxLength={60} />
                <div className="field">
                  <label htmlFor="club-description">Description</label>
                  <textarea id="club-description" name="description" className="input" rows={3} defaultValue={club.description} required maxLength={500} />
                </div>
                <div className="field">
                  <label htmlFor="colour">Colour</label>
                  <select id="colour" name="colour" className="input" defaultValue={club.colour}>
                    {CLUB_COLOURS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="emblem">Emblem</label>
                  <select id="emblem" name="emblem" className="input" defaultValue={club.emblem}>
                    {CLUB_EMBLEMS.map((name) => <option key={name} value={name}>{name[0]!.toUpperCase() + name.slice(1)}</option>)}
                  </select>
                </div>
              </ApiForm>
            </div>
          </details>
        </section>
      ) : null}
    </Page>
  );
}
