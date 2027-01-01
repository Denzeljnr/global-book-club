import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { listReports } from '@/server/services/admin';
import { listBookReports } from '@/server/services/moderation';

export const metadata: Metadata = { title: 'Reports' };

export default async function ReportsPage() {
  await requireAdmin();
  const [reports, books] = await Promise.all([listReports(), listBookReports()]);
  const time = (value: Date) => `${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(value)} UTC`;
  return (
    <AdminPage title="Reports">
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
                <div className="mt-3 flex flex-wrap items-start gap-3">
                  {report.book.club ? <a href={`/api/admin/books/${report.book.id}/open`} className="linkish" download>Open for moderation (logged)</a> : null}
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
              <blockquote className="my-2 border-l-4 border-rule pl-3 whitespace-pre-wrap">{report.message.content}</blockquote>
              <p>
                <strong>{report.reporter.name} says:</strong> {report.reason}
              </p>
              <div className="mt-3 flex flex-wrap items-start gap-3">
                {report.message.group ? <Link href={`/admin/groups/${report.message.group.id}`} className="linkish">View chat</Link> : null}
                <ActionButton action={`/api/messages/${report.message.id}`} method="DELETE" label="Delete message" confirm="Delete this message for everyone?" danger />
                <ActionButton action={`/api/admin/reports/${report.id}`} method="PATCH" label="Dismiss report" quiet />
              </div>
            </li>
          ))}
        </ul>
      ) : books.length ? null : (
        <p>No open reports.</p>
      )}
    </AdminPage>
  );
}
