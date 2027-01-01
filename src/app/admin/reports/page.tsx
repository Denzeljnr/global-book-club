import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { listReports } from '@/server/services/admin';

export const metadata: Metadata = { title: 'Reports' };

export default async function ReportsPage() {
  await requireAdmin();
  const reports = await listReports();
  return (
    <AdminPage title="Reports">
      {reports.length ? (
        <ul className="flex max-w-2xl flex-col gap-4">
          {reports.map((report) => (
            <li key={report.id} className="sheet">
              <p className="hint">
                {report.message.user?.name ?? 'Former member'} in {report.message.group.name}
              </p>
              {report.message.quote ? <blockquote className="passage-quote">{report.message.quote.text}</blockquote> : null}
              <blockquote className="my-2 border-l-4 border-rule pl-3 whitespace-pre-wrap">{report.message.content}</blockquote>
              <p>
                <strong>{report.reporter.name} says:</strong> {report.reason}
              </p>
              <div className="mt-3 flex flex-wrap items-start gap-3">
                <Link href={`/admin/groups/${report.message.groupId}`} className="linkish">View chat</Link>
                <ActionButton action={`/api/messages/${report.message.id}`} method="DELETE" label="Delete message" confirm="Delete this message for everyone?" danger />
                <ActionButton action={`/api/admin/reports/${report.id}`} method="PATCH" label="Dismiss report" quiet />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>No open reports.</p>
      )}
    </AdminPage>
  );
}
