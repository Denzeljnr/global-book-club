import { plural } from '@/lib/plural';
import type { Metadata } from 'next';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { db } from '@/server/db';
import { getSettings } from '@/server/services/cycles';
import { Preview, Settings } from './CycleControls';

export const metadata: Metadata = { title: 'Reading cycles' };

const date = (value: Date) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(value);

export default async function CyclesPage() {
  await requireAdmin();
  const [cycles, settings] = await Promise.all([
    db().cycle.findMany({
      where: { clubId: null },
      orderBy: { startsAt: 'desc' },
      take: 24,
      include: { _count: { select: { assignments: true, groups: true } } },
    }),
    getSettings(),
  ]);
  const active = cycles.find((c) => c.status === 'active');
  return (
    <AdminPage title="Reading cycles">
      <div className="flex max-w-2xl flex-col gap-8">
        <section>
          {active ? (
            <>
              <h2>{active.label} is running</h2>
              <p className="my-2">
                {plural(active._count.assignments, 'reader')} in {plural(active._count.groups, 'group')}. It ends on {date(active.endsAt)} at 00:05 UTC.
              </p>
              <ActionButton
                action="/api/admin/cycles/end"
                body={{ cycleId: active.id }}
                label="End this read now"
                confirm={`End the read? Chats become read-only and books move to history.${settings.automaticCycles ? ' The next read starts straight away.' : ''}`}
                done="The read has ended."
                danger
              />
            </>
          ) : (
            <>
              <h2>No read is running</h2>
              <p className="my-2">Preview the groups first, then start. Every member with preferences gets a book.</p>
              <div className="flex flex-col gap-4">
                <Preview />
                <ActionButton
                  action="/api/admin/cycles/start"
                  label="Start this month's read"
                  confirm="Give every member a book and open the group chats?"
                  done="The read has started."
                />
              </div>
            </>
          )}
        </section>
        <section className="section">
          <h2 className="mb-2">Settings</h2>
          <Settings automaticCycles={settings.automaticCycles} maxGroupSize={settings.maxGroupSize} />
        </section>
        <section className="section">
          <h2 className="mb-2">Past reads</h2>
          <ul>
            {cycles.filter((c) => c.status === 'archived').map((c) => (
              <li key={c.id} className="border-b border-rule py-2">
                {c.label}: {plural(c._count.assignments, 'reader')} in {plural(c._count.groups, 'group')}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </AdminPage>
  );
}
