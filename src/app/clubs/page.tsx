import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/ActionButton';
import { ClubBadge } from '@/components/ClubBadge';
import { Page } from '@/components/Page';
import { ListFilters } from '@/components/ListFilters';
import { Pager } from '@/components/Pager';
import { matches, oneOf, pageNumber, param, slicePage, type Params } from '@/lib/list';
import { searchText } from '@/lib/search-text';
import { requireUser } from '@/lib/server-user';
import { plural } from '@/lib/plural';
import { db } from '@/server/db';
import { myClubs } from '@/server/services/clubs';

export const metadata: Metadata = { title: 'My clubs' };

const STATE: Record<string, string> = { pending: 'Waiting for approval', paused: 'Paused', rejected: 'Not approved' };

export default async function ClubsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireUser();
  const [clubs, me] = await Promise.all([
    myClubs(user.id),
    db().user.findUniqueOrThrow({ where: { id: user.id }, select: { inGeneralClub: true } }),
  ]);
  const hosting = clubs.some((c) => c.hostId === user.id && c.status !== 'rejected');
  const many = clubs.length > 6;
  const query = await searchParams;
  const q = many ? await searchText(query) : '';
  const sort = oneOf(param(query, 'sort'), ['oldest', 'name']);
  const matching = clubs.filter((c) => matches(q, c.name));
  if (sort === 'name') matching.sort((a, b) => a.name.localeCompare(b.name));
  const list = many ? slicePage(matching, pageNumber(query)) : { rows: clubs, total: clubs.length, page: 1 };
  return (
    <Page>
      <h1 className="mb-5">My clubs</h1>
      {many ? (
        <div className="mb-4 max-w-2xl">
          <ListFilters search="Search your clubs" q={q} choices={[{ name: 'sort', label: 'Sort by', value: sort, options: [['oldest', 'Oldest first'], ['name', 'Name']] }]} />
          <Pager total={list.total} page={list.page} params={query} noun="club" />
          {!list.total ? <p>No club matches. Try a shorter part of the name.</p> : null}
        </div>
      ) : null}
      <ul className="flex max-w-2xl flex-col gap-3">
        <li className="sheet flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="!text-lg">The general club</h2>
            <p className="hint">{me.inGeneralClub ? 'You get a book every month.' : 'You are not taking part.'}</p>
          </div>
          {me.inGeneralClub ? (
            <Link href="/dashboard" className="btn btn-quiet">Open</Link>
          ) : (
            <ActionButton action="/api/general" method="PUT" body={{ takePart: true }} label="Join the general club" />
          )}
        </li>
        {list.rows.map((club) => (
          <li key={club.id} className="sheet club-card" style={{ borderTopColor: club.colour }}>
            <div className="flex items-start gap-3">
              <ClubBadge club={club} />
              <div className="min-w-0 flex-1">
                <h2 className="!text-lg [overflow-wrap:anywhere]">
                  {club.status === 'rejected' ? club.name : <Link href={`/clubs/${club.id}`} className="linkish">{club.name}</Link>}
                </h2>
                <p className="hint">
                  {plural(club._count.members, 'member')}
                  {club.hostId === user.id ? ', you are the Host' : ''}
                  {STATE[club.status] ? `. ${STATE[club.status]}` : ''}
                </p>
                {club.status === 'rejected' ? <p>Reason: {club.reason}</p> : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {!clubs.length ? <p className="mt-4 max-w-2xl">You are not in a private club yet. Open an invite link from a Host, or start your own.</p> : null}
      {!hosting ? <Link href="/clubs/new" className="btn mt-5">Start a club</Link> : null}
    </Page>
  );
}
