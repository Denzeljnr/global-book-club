import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { ListFilters } from '@/components/ListFilters';
import { Pager } from '@/components/Pager';
import { oneOf, pageNumber, param, type Params } from '@/lib/list';
import { findReports, inOrder, REPORT_SORT } from '@/server/services/search';
import { requireAdmin } from '@/lib/server-user';
import { listReports } from '@/server/services/admin';
import { listBookReports } from '@/server/services/moderation';

export const metadata: Metadata = { title: 'Reports' };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const filter = {
    status: oneOf(param(params, 'status'), ['open', 'resolved']),
    kind: oneOf(param(params, 'kind'), ['', 'message', 'book']),
    from: param(params, 'from'),
    to: param(params, 'to'),
    sort: oneOf(param(params, 'sort'), REPORT_SORT),
  };
  const found = await findReports(filter, pageNumber(params));
  const ids = (kind: string) => found.rows.filter((r) => r.kind === kind);
  const [reports, books] = await Promise.all([
    listReports(ids('message').map((r) => r.id)).then((rows) => inOrder(ids('message'), rows)),
    listBookReports(ids('book').map((r) => r.id)).then((rows) => inOrder(ids('book'), rows)),
  ]);
  const open = filter.status === 'open';
  const time = (value: Date) => `${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(value)} UTC`;
  return (
    <AdminPage title="Reports">
      <ListFilters
        choices={[
          { name: 'status', label: 'Show', value: filter.status, options: [['open', 'Open'], ['resolved', 'Resolved']] },
          { name: 'kind', label: 'About', value: filter.kind, options: [['', 'Messages and books'], ['message', 'Messages'], ['book', 'Books']] },
          { name: 'sort', label: 'Sort by', value: filter.sort, options: [['oldest', 'Oldest first'], ['newest', 'Newest first']] },
        ]}
        dates={[
          { name: 'from', label: 'Reported from', type: 'date', value: filter.from },
          { name: 'to', label: 'Reported until', type: 'date', value: filter.to },
        ]}
      />
      <Pager total={found.total} page={found.page} params={params} noun="report" />
      {books.length ? (
        <section aria-labelledby="book-reports" className="mb-8">
          <h2 id="book-reports" className="mb-3">Books</h2>
          <ul className="flex max-w-2xl flex-col gap-4">
            {books.map((report) => (
              <li key={report.id} className="sheet">
                <p className="hint">
                  {report.book.title}, {report.book.author} ({report.book.club ? `private club: ${report.book.club.name}` : 'general library'})
                  {report.book.hiddenAt ? '. Hidden until you decide.' : ''}
                </p>
                <p><strong>{report.reporter.name} says:</strong> {report.reason}</p>
                <p className="hint">{time(report.createdAt)}</p>
                {open ? null : <p><strong>{report.status === 'upheld' ? 'Book removed.' : 'Dismissed.'}</strong></p>}
                <div className={open ? 'mt-3 flex flex-wrap items-start gap-3' : 'hidden'}>
                  {report.book.club ? <a href={`/api/admin/books/${report.book.id}/open`} className="linkish" download>Open for moderation (logged)</a> : null}
                  {report.book.club && report.book.coverImage ? <a href={`/api/admin/books/${report.book.id}/open?part=cover`} className="linkish" target="_blank" rel="noreferrer">View cover (logged)</a> : null}
                  <ActionButton action={`/api/admin/books/${report.book.id}/review`} body={{ action: 'remove' }} label="Remove book" confirm={`Remove “${report.book.title}” for breaking the rules? The same file will be blocked for good.`} danger />
                  <ActionButton action={`/api/admin/books/${report.book.id}/review`} body={{ action: 'dismiss' }} label="Keep the book" quiet />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {reports.length ? (
        <ul className="flex max-w-2xl flex-col gap-4">
          {reports.map((report) => (
            <li key={report.id} className="sheet">
              <p className="hint">
                {report.message.user?.name ?? 'Former member'} in {report.message.group?.name ?? `a private club (${report.message.club})`}, sent {time(report.message.createdAt)}
                {report.message.deletedAt ? '. Already removed from the chat.' : ''}
              </p>
              {report.message.quote ? <blockquote className="passage-quote">{report.message.quote.text}</blockquote> : null}
              {report.message.content ? (
                <blockquote className="my-2 border-l-4 border-rule pl-3 whitespace-pre-wrap">{report.message.content}</blockquote>
              ) : (
                <p className="hint my-2">{report.message.club && !open ? 'A private club’s message is not shown once its report is settled.' : 'The message was removed.'}</p>
              )}
              <p>
                <strong>{report.reporter.name} says:</strong> {report.reason}
              </p>
              {open ? null : <p><strong>{report.status === 'removed' ? 'Message removed.' : 'Dismissed.'}</strong></p>}
              <div className="mt-3 flex flex-wrap items-start gap-3">
                {report.message.group ? <Link href={`/admin/groups/${report.message.group.id}`} className="linkish">View chat</Link> : null}
                {open ? <ActionButton action={`/api/messages/${report.message.id}`} method="DELETE" label="Delete message" confirm="Delete this message for everyone?" danger /> : null}
                {open ? <ActionButton action={`/api/admin/reports/${report.id}`} method="PATCH" label="Dismiss report" quiet /> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : books.length ? null : (
        <p>{open && !filter.kind && !filter.from && !filter.to ? 'No open reports.' : 'No report matches. Try other dates, or clear the filters.'}</p>
      )}
    </AdminPage>
  );
}
