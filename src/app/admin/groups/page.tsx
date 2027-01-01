import { plural } from '@/lib/plural';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { listGroups } from '@/server/services/admin';

export const metadata: Metadata = { title: 'Groups' };

export default async function GroupsPage() {
  await requireAdmin();
  const groups = await listGroups();
  return (
    <AdminPage title="Groups">
      {[['Active', groups.filter((g) => !g.archivedAt)], ['Archived', groups.filter((g) => g.archivedAt)]].map(([label, list]) => (
        <section key={label as string} className="mb-8 max-w-2xl">
          <h2 className="mb-2">{label as string}</h2>
          {(list as typeof groups).length ? (
            <ul>
              {(list as typeof groups).map((g) => (
                <li key={g.id} className="border-t border-rule">
                  <Link href={`/admin/groups/${g.id}`} className="block py-2 text-ink no-underline hover:bg-leaf">
                    <strong className="underline">{g.name}</strong>
                    <span className="hint block">
                      {g.cycle.label}. {plural(g._count.assignments, 'reader')}, {plural(g._count.messages, 'message')}.
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>None.</p>
          )}
        </section>
      ))}
    </AdminPage>
  );
}
