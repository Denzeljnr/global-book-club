import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { AppError } from '@/server/errors';
import { getMember } from '@/server/services/admin';
import { ResetLink } from './ResetLink';

export const metadata: Metadata = { title: 'Member' };

export default async function MemberPage({ params }: { params: Promise<{ userId: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).userId);
  if (!id.success) notFound();
  const member = await getMember(id.data).catch((error) => {
    if (error instanceof AppError) notFound();
    throw error;
  });
  const preference = member.preference;
  return (
    <AdminPage title={member.name}>
      <p className="break-all">{member.email}</p>
      <p>Joined {new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' }).format(member.createdAt)}</p>
      <p>
        {preference
          ? `Reads ${preference.genres.map((g) => g.name).join(', ')}. Reading pace: ${preference.readingFrequency}. Prefers ${preference.format} books.`
          : 'Has not chosen preferences yet.'}
      </p>
      {preference?.favourites ? <p>Favourites: {preference.favourites}</p> : null}
      <h2 className="mt-6 mb-2">Books</h2>
      <ul>
        {member.assignments.map((a) => (
          <li key={a.groupId} className="border-t border-rule">
            <Link href={`/admin/groups/${a.groupId}`} className="linkish">{a.cycle.label}: {a.book.title}</Link>
          </li>
        ))}
      </ul>
      {!member.assignments.length ? <p>No books yet.</p> : null}
      {member.role === 'member' ? (
        <div className="section mt-6 flex flex-col gap-4">
          <ResetLink userId={member.id} />
          <ActionButton
            key={String(!!member.suspendedAt)}
            action={`/api/admin/members/${member.id}`}
            method="PATCH"
            body={{ suspended: !member.suspendedAt }}
            label={member.suspendedAt ? 'Restore member' : 'Suspend member'}
            confirm={member.suspendedAt ? 'Let this member log in again?' : 'Suspend this member and sign them out everywhere?'}
            done="Saved."
            danger={!member.suspendedAt}
          />
        </div>
      ) : null}
    </AdminPage>
  );
}
