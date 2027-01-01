import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/ActionButton';
import { ClubBadge } from '@/components/ClubBadge';
import { Page } from '@/components/Page';
import { requireUser } from '@/lib/server-user';
import { plural } from '@/lib/plural';
import { db } from '@/server/db';
import { myClubs } from '@/server/services/clubs';

export const metadata: Metadata = { title: 'My clubs' };

const STATE: Record<string, string> = { pending: 'Waiting for approval', paused: 'Paused', rejected: 'Not approved' };

export default async function ClubsPage() {
  const user = await requireUser();
  const [clubs, me] = await Promise.all([
    myClubs(user.id),
    db().user.findUniqueOrThrow({ where: { id: user.id }, select: { inGeneralClub: true } }),
  ]);
  const hosting = clubs.some((c) => c.hostId === user.id && c.status !== 'rejected');
  return (
    <Page>
      <h1 className="mb-5">My clubs</h1>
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
        {clubs.map((club) => (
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
