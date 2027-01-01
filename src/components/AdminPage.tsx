import Link from 'next/link';
import { Page } from './Page';

const SECTIONS = [
  ['/admin', 'Overview'],
  ['/admin/books', 'Books'],
  ['/admin/members', 'Members'],
  ['/admin/clubs', 'Clubs'],
  ['/admin/groups', 'Groups'],
  ['/admin/reports', 'Reports'],
  ['/admin/cycles', 'Cycles'],
] as const;

export function AdminPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Page>
      <nav aria-label="Admin sections" className="mb-6 flex flex-wrap gap-x-5 border-b border-rule">
        {SECTIONS.map(([href, label]) => (
          <Link key={href} href={href} className="linkish">{label}</Link>
        ))}
      </nav>
      <h1 className="mb-5">{title}</h1>
      {children}
    </Page>
  );
}
