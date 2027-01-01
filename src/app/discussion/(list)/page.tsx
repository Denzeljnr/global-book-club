import type { Metadata } from 'next';
import Link from 'next/link';
import { Cover } from '@/components/Cover';
import { Page } from '@/components/Page';
import { requireUser } from '@/lib/server-user';
import { listDiscussions } from '@/server/services/dashboard';

export const metadata: Metadata = { title: 'Discussion' };

export default async function DiscussionsPage() {
  const user = await requireUser();
  const groups = await listDiscussions(user.id);
  return (
    <Page>
      <h1 className="mb-4">Your discussions</h1>
      {groups.length ? (
        <ul className="max-w-2xl divide-y divide-rule">
          {groups.map((group) => (
            <li key={group.groupId}>
              <Link href={`/discussion/${group.groupId}`} className="grid grid-cols-[4rem_1fr] gap-4 py-4 text-ink no-underline hover:bg-leaf">
                <Cover book={group.book} />
                <span>
                  <strong className="block font-serif text-lg underline">{group.name}</strong>
                  <span className="hint block">{group.book.author}, {group.cycleLabel}</span>
                  <span className="block">
                    {group.archived ? 'Archived' : group.unread ? `${group.unread} unread` : 'Up to date'}
                    {group.mentioned ? <span className="mentioned ml-2">mentioned you</span> : null}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sheet max-w-xl">You will join a discussion as soon as you are given your first book.</p>
      )}
    </Page>
  );
}
