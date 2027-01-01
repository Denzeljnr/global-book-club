import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { overview } from '@/server/services/admin';

export const metadata: Metadata = { title: 'Admin overview' };

export default async function AdminOverview() {
  await requireAdmin();
  const data = await overview();
  const rows: [string, React.ReactNode][] = [
    ['Members', <Link key="m" href="/admin/members">{data.members}</Link>],
    ['Active groups', <Link key="g" href="/admin/groups">{data.activeGroups}</Link>],
    ['Current read', <Link key="c" href="/admin/cycles">{data.cycle?.label ?? 'None running'}</Link>],
    ['Club applications', <Link key="a" href="/admin/clubs">{data.applications}</Link>],
    ['Storage used', <Link key="s" href="/admin/clubs">{data.storage.percent}% of 1 GB</Link>],
    ['Open reports', <Link key="r" href="/admin/reports">{data.openReports}</Link>],
  ];
  return (
    <AdminPage title="Overview">
      {data.storage.warn ? (
        <p className="notice notice-error mb-4 max-w-md" role="alert">
          Storage is {data.storage.percent}% full. {data.storage.full ? 'Uploads are stopped.' : 'Uploads stop at 90%.'}
        </p>
      ) : null}
      <dl className="max-w-md">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-h-11 items-center justify-between border-b border-rule">
            <dt>{label}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <h2 className="mt-8 mb-2">Active books by genre</h2>
      <ul className="max-w-md">
        {data.genres.map((genre) => (
          <li key={genre.id} className="flex min-h-11 items-center justify-between gap-3 border-b border-rule">
            <span>{genre.name}</span>
            <span>
              {genre.low ? <strong className="mr-3 text-rust">Running low</strong> : null}
              {genre.books}
            </span>
          </li>
        ))}
      </ul>
    </AdminPage>
  );
}
