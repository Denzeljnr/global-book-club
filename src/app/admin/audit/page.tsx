import type { Metadata } from 'next';
import { AdminPage } from '@/components/AdminPage';
import { ListFilters } from '@/components/ListFilters';
import { Pager } from '@/components/Pager';
import { oneOf, pageNumber, param, type Params } from '@/lib/list';
import { searchText } from '@/lib/search-text';
import { requireAdmin } from '@/lib/server-user';
import { AUDIT_SORT, auditActions, findAudit } from '@/server/services/search';

export const metadata: Metadata = { title: 'Audit log' };

const time = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
/** "member.reset_link" reads as "Member: reset link". */
const words = (action: string) => {
  const [area, ...rest] = action.split('.');
  return `${area![0]!.toUpperCase()}${area!.slice(1)}: ${rest.join(' ').replaceAll('_', ' ')}`;
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const actions = await auditActions();
  const person = await searchText(params);
  const filter = {
    person,
    action: actions.includes(param(params, 'action')) ? param(params, 'action') : '',
    from: param(params, 'from'),
    to: param(params, 'to'),
    sort: oneOf(param(params, 'sort'), AUDIT_SORT),
  };
  const { rows, total, page } = await findAudit(filter, pageNumber(params));
  return (
    <AdminPage title="Audit log">
      <ListFilters
        search="Search by person"
        q={person}
        choices={[
          { name: 'action', label: 'Action', value: filter.action, options: [['', 'Every action'], ...actions.map((a) => [a, words(a)] as const)] },
          { name: 'sort', label: 'Sort by', value: filter.sort, options: [['newest', 'Newest first'], ['oldest', 'Oldest first']] },
        ]}
        dates={[
          { name: 'from', label: 'From', type: 'date', value: filter.from },
          { name: 'to', label: 'Until', type: 'date', value: filter.to },
        ]}
      />
      <Pager total={total} page={page} params={params} noun="entry" />
      {!rows.length ? <p>Nothing matches. Try another name or date, or clear the filters.</p> : null}
      <ul className="max-w-2xl">
        {rows.map((entry) => (
          <li key={entry.id} className="border-t border-rule py-2 [overflow-wrap:anywhere]">
            <strong>{words(entry.action)}</strong>
            {entry.subject ? ` (${entry.subject})` : ''}
            <span className="hint block">{entry.admin?.name ?? 'Former admin'}, {time.format(entry.createdAt)} UTC</span>
            {entry.reason ? <span className="block">Reason: {entry.reason}</span> : null}
          </li>
        ))}
      </ul>
    </AdminPage>
  );
}
