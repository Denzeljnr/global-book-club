import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { searchMembers } from '@/server/services/admin';

export const metadata: Metadata = { title: 'Members' };

export default async function MembersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdmin();
  const q = String((await searchParams).q ?? '').trim().slice(0, 100);
  const members = await searchMembers(q);
  return (
    <AdminPage title="Members">
      <form role="search" className="mb-4 flex max-w-xl gap-2">
        <label htmlFor="q" className="sr-only">Search by name or email</label>
        <input id="q" name="q" className="input" defaultValue={q} placeholder="Name or email" />
        <button className="btn">Search</button>
      </form>
      <ul className="max-w-2xl">
        {members.map((m) => (
          <li key={m.id} className="border-t border-rule">
            <Link href={`/admin/members/${m.id}`} className="block py-3 text-ink no-underline hover:bg-leaf">
              <strong className="underline">{m.name}</strong>
              {m.role === 'admin' ? ' (admin)' : ''}
              {m.suspendedAt ? <strong className="text-rust"> Suspended</strong> : null}
              <span className="hint block break-all">{m.email}</span>
            </Link>
          </li>
        ))}
      </ul>
      {!members.length ? <p>No member matches that search.</p> : null}
    </AdminPage>
  );
}
