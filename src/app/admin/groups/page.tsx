import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPage } from '@/components/AdminPage';
import { ListFilters } from '@/components/ListFilters';
import { Pager } from '@/components/Pager';
import { oneOf, pageNumber, param, type Params } from '@/lib/list';
import { plural } from '@/lib/plural';
import { searchText } from '@/lib/search-text';
import { requireAdmin } from '@/lib/server-user';
import { db } from '@/server/db';
import { findGroups, GROUP_SORT, inOrder } from '@/server/services/search';

export const metadata: Metadata = { title: 'Groups' };

export default async function GroupsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const q = await searchText(params);
  const status = oneOf(param(params, 'status'), ['', 'active', 'archived']);
  const month = param(params, 'month');
  const sort = oneOf(param(params, 'sort'), GROUP_SORT);
  const found = await findGroups(q, status, month, sort, pageNumber(params));
  const groups = inOrder(
    found.rows,
    await db().group.findMany({
      where: { id: { in: found.rows.map((r) => r.id) } },
      select: {
        id: true, name: true, archivedAt: true,
        cycle: { select: { label: true } },
        _count: { select: { assignments: true, messages: true } },
      },
    }),
  );
  return (
    <AdminPage title="Groups">
      <ListFilters
        search="Search by book or member name"
        q={q}
        choices={[
          { name: 'status', label: 'Show', value: status, options: [['', 'Active and archived'], ['active', 'Active'], ['archived', 'Archived']] },
          { name: 'sort', label: 'Sort by', value: sort, options: [['newest', 'Active, then newest'], ['oldest', 'Oldest first'], ['name', 'Name']] },
        ]}
        dates={[{ name: 'month', label: 'Month', type: 'month', value: month }]}
      />
      <Pager total={found.total} page={found.page} params={params} noun="group" />
      {!groups.length ? <p>No group matches. Try another name or month, or clear the filters.</p> : null}
      <ul className="max-w-2xl">
        {groups.map((g) => (
          <li key={g.id} className="border-t border-rule">
            <Link href={`/admin/groups/${g.id}`} className="block py-2 text-ink no-underline hover:bg-leaf">
              <strong className="underline">{g.name}</strong>
              <span className="hint block">
                {g.cycle.label}{g.archivedAt ? ', archived' : ''}. {plural(g._count.assignments, 'reader')}, {plural(g._count.messages, 'message')}.
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </AdminPage>
  );
}
