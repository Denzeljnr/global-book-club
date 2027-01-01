import Link from 'next/link';
import { waitingCounts } from '@/server/services/admin';
import { Page } from './Page';

const SECTIONS = [
  ['/admin', 'Overview'],
  ['/admin/books', 'Books'],
  ['/admin/members', 'Members'],
  ['/admin/clubs', 'Clubs'],
  ['/admin/groups', 'Groups'],
  ['/admin/reports', 'Reports'],
  ['/admin/audit', 'Audit log'],
  ['/admin/cycles', 'Cycles'],
] as const;

export async function AdminPage({ title, children }: { title: string; children: React.ReactNode }) {
  const counts = await waitingCounts();
  const waiting: Record<string, number> = { '/admin/clubs': counts.clubs, '/admin/reports': counts.reports };
  return (
    <Page>
      <nav aria-label="Admin sections" className="mb-6 flex flex-wrap gap-x-5 border-b border-rule">
        {SECTIONS.map(([href, label]) => (
          <Link key={href} href={href} className="linkish">
            {label}
            {waiting[href] ? (
              <span className="badge ml-1">
                {waiting[href]}
                <span className="sr-only"> waiting</span>
              </span>
            ) : null}
          </Link>
        ))}
      </nav>
      <h1 className="mb-5">{title}</h1>
      {children}
    </Page>
  );
}
