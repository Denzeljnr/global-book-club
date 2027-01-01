import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPage } from '@/components/AdminPage';
import { ListFilters } from '@/components/ListFilters';
import { Pager } from '@/components/Pager';
import { oneOf, pageNumber, param, type Params } from '@/lib/list';
import { searchText } from '@/lib/search-text';
import { requireAdmin } from '@/lib/server-user';
import { findMembers, MEMBER_SORT, MEMBER_STATUS } from '@/server/services/search';

export const metadata: Metadata = { title: 'Members' };

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const STATUS_LABELS = ['Everyone', 'Active', 'Suspended', 'In a private club', 'Hosts', 'No preferences yet'];
const SORT_LABELS = ['Newest first', 'Oldest first', 'Name'];

export default async function MembersPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const q = await searchText(params);
  const status = oneOf(param(params, 'status'), MEMBER_STATUS);
  const sort = oneOf(param(params, 'sort'), MEMBER_SORT);
  const { rows, total, page } = await findMembers(q, status, sort, pageNumber(params));
  const state = (m: (typeof rows)[number]) => (m.suspendedAt ? 'Suspended' : m.role === 'admin' ? 'Admin' : 'Active');
  const view = (m: (typeof rows)[number]) => (
    <Link href={`/admin/members/${m.id}`} className="btn btn-quiet">
      View<span className="sr-only"> {m.name}</span>
    </Link>
  );
  return (
    <AdminPage title="Members">
      <ListFilters
        search="Search by name or email"
        q={q}
        choices={[
          { name: 'status', label: 'Show', value: status, options: MEMBER_STATUS.map((v, i) => [v, STATUS_LABELS[i]!] as const) },
          { name: 'sort', label: 'Sort by', value: sort, options: MEMBER_SORT.map((v, i) => [v, SORT_LABELS[i]!] as const) },
        ]}
      />
      <Pager total={total} page={page} params={params} noun="member" />
      {!rows.length ? <p>No member matches. Try a shorter part of the name, or clear the filters.</p> : null}
      {rows.length ? (
        <>
          <table className="records hidden md:table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Status</th>
                <th scope="col">Joined</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td><strong>{m.name}</strong></td>
                  <td>{m.email}</td>
                  <td className={m.suspendedAt ? 'text-rust' : ''}>{state(m)}</td>
                  <td>{date.format(m.createdAt)}</td>
                  <td>{view(m)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="flex flex-col gap-3 md:hidden">
            {rows.map((m) => (
              <li key={m.id} className="sheet flex flex-col items-start gap-1">
                <strong className="[overflow-wrap:anywhere]">{m.name}</strong>
                <span className="hint break-all">{m.email}</span>
                <span className={m.suspendedAt ? 'text-rust' : ''}>{state(m)}, joined {date.format(m.createdAt)}</span>
                {view(m)}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </AdminPage>
  );
}
