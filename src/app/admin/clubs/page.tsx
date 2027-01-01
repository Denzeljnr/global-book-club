import type { Metadata } from 'next';
import { ActionButton } from '@/components/ActionButton';
import { AdminPage } from '@/components/AdminPage';
import { ApiForm, Field } from '@/components/Form';
import { ListFilters } from '@/components/ListFilters';
import { Pager } from '@/components/Pager';
import { oneOf, pageNumber, param, type Params } from '@/lib/list';
import { searchText } from '@/lib/search-text';
import { clubBytes } from '@/server/services/club-reads';
import { CLUB_SORT, CLUB_STATUS, findClubs, inOrder } from '@/server/services/search';
import { limitsFor } from '@/lib/clubs';
import { plural } from '@/lib/plural';
import { requireAdmin } from '@/lib/server-user';
import { db } from '@/server/db';
import { storageUse } from '@/server/services/books';
import { getSettings } from '@/server/services/cycles';

export const metadata: Metadata = { title: 'Clubs' };

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

export default async function AdminClubsPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const q = await searchText(params);
  const status = oneOf(param(params, 'status'), CLUB_STATUS);
  const sort = oneOf(param(params, 'sort'), CLUB_SORT);
  const found = await findClubs(q, status, sort, pageNumber(params));
  // Only what is needed to run the site: no chats, and members' names only for choosing a new Host.
  const [clubs, settings, storage] = await Promise.all([
    db().club.findMany({
      where: { id: { in: found.rows.map((r) => r.id) } },
      include: {
        host: { select: { name: true, email: true } },
        members: { where: { status: 'active' }, select: { user: { select: { id: true, name: true } } } },
        books: { where: { removedAt: null }, orderBy: { title: 'asc' }, select: { id: true, title: true, coverImage: true } },
      },
    }),
    getSettings(),
    storageUse(),
  ]);
  const listed = inOrder(found.rows, clubs);
  const pending = listed.filter((c) => c.status === 'pending');
  const open = listed.filter((c) => c.status !== 'pending');
  const used = new Map(await Promise.all(listed.map(async (c) => [c.id, await clubBytes(c.id)] as const)));
  return (
    <AdminPage title="Clubs">
      <p className={storage.warn ? 'notice notice-error mb-4' : 'hint mb-4'}>
        Storage: {mb(storage.used)} MB of 1024 MB ({storage.percent}%).
        {storage.full ? ' Uploads are stopped.' : storage.warn ? ' Uploads stop at 90%.' : ''}
      </p>
      <ListFilters
        search="Search by club or Host name"
        q={q}
        choices={[
          { name: 'status', label: 'Show', value: status, options: [['open', 'All open clubs'], ['pending', 'Waiting'], ['active', 'Active'], ['paused', 'Paused'], ['closed', 'Closed']] },
          { name: 'sort', label: 'Sort by', value: sort, options: [['oldest', 'Oldest first'], ['newest', 'Newest first'], ['name', 'Name']] },
        ]}
      />
      <Pager total={found.total} page={found.page} params={params} noun="club" />
      {!found.total && (q || status !== 'open') ? <p className="mb-4">No club matches. Try another name, or clear the filters.</p> : null}
      <div className="flex max-w-2xl flex-col gap-8">
        <section aria-labelledby="applications">
          <h2 id="applications">Applications</h2>
          <div className="my-3">
            <ActionButton
              action="/api/admin/settings"
              method="PATCH"
              body={{ autoApproveClubs: !settings.autoApproveClubs }}
              label={settings.autoApproveClubs ? 'Switch automatic approval off' : 'Switch automatic approval on'}
              confirm={settings.autoApproveClubs ? undefined : 'Let new clubs open without your approval? They start with 15 members and 3 uploaded books.'}
              quiet
            />
            <p className="hint mt-1">Automatic approval is {settings.autoApproveClubs ? 'on' : 'off'}.</p>
          </div>
          {pending.length ? (
            <ul className="flex flex-col gap-4">
              {pending.map((club) => (
                <li key={club.id} className="sheet">
                  <h3 className="[overflow-wrap:anywhere]">{club.name}</h3>
                  <p className="hint">Asked by {club.host?.name} ({club.host?.email}). {plural(club.members.length, 'member')}, {mb(used.get(club.id)!)} MB used.</p>
                  <p className="my-2 [overflow-wrap:anywhere]">{club.description}</p>
                  <div className="flex flex-col gap-3">
                    <ActionButton action={`/api/admin/clubs/${club.id}`} body={{ action: 'approve' }} label="Approve" />
                    <ApiForm action={`/api/admin/clubs/${club.id}`} submit="Reject" extra={{ action: 'reject' }} danger>
                      <Field label="Reason for rejecting" name="reason" required maxLength={500} />
                    </ApiForm>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p>{q || status !== 'open' ? 'No applications among these results.' : 'No applications are waiting.'}</p>
          )}
        </section>

        <section aria-labelledby="open">
          <h2 id="open">Clubs</h2>
          {open.length ? null : <p className="mt-2">No clubs yet.</p>}
          <ul className="mt-3 flex flex-col gap-4">
            {open.map((club) => {
              const limits = limitsFor(club);
              const url = `/api/admin/clubs/${club.id}`;
              return (
                <li key={club.id} className="sheet">
                  <h3 className="[overflow-wrap:anywhere]">{club.name}</h3>
                  <p className="hint">
                    Host: {club.host?.name ?? 'none'}. {plural(club.members.length, 'member')}, {mb(used.get(club.id)!)} MB of uploads.
                    {club.status === 'paused' ? ' Paused.' : club.status === 'closed' ? ' Closed.' : ''}
                  </p>
                  {club.status === 'closed' ? null : (
                  <details>
                    <summary className="linkish">Manage<span className="sr-only"> {club.name}</span></summary>
                    <div className="mt-2 flex flex-col gap-4">
                      {club.books.length ? (
                        <ul className="divide-y divide-rule">
                          {club.books.map((book) => (
                            <li key={book.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                              <span>{book.title}</span>
                              <span className="flex flex-wrap items-start gap-2">
                                {book.coverImage ? <a href={`/api/admin/books/${book.id}/open?part=cover`} className="linkish" target="_blank" rel="noreferrer">View cover (logged)</a> : null}
                                <a href={`/api/admin/books/${book.id}/open`} className="linkish" download>Open for moderation (logged)</a>
                                <ActionButton action={`/api/admin/books/${book.id}/review`} body={{ action: 'remove' }} label="Remove book" confirm={`Remove “${book.title}” for breaking the rules? The same file will be blocked for good.`} danger />
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      <ApiForm action={url} submit="Send warning" extra={{ action: 'warn' }} resetOnSuccess>
                        <Field label="Warning to the Host" name="reason" required maxLength={500} />
                      </ApiForm>
                      {club.status === 'paused' ? (
                        <ActionButton action={url} body={{ action: 'unpause' }} label="Restart club" />
                      ) : (
                        <ActionButton action={url} body={{ action: 'pause' }} label="Pause club" confirm="Pause? Members can read, but nobody can post, upload or join." quiet />
                      )}
                      <ApiForm action={url} submit="Change Host" extra={{ action: 'host' }}>
                        <div className="field">
                          <label htmlFor={`host-${club.id}`}>New Host</label>
                          <select id={`host-${club.id}`} name="userId" className="input">
                            {club.members.map((m) => <option key={m.user.id} value={m.user.id}>{m.user.name}</option>)}
                          </select>
                        </div>
                      </ApiForm>
                      <ApiForm action={url} submit="Save limits" extra={{ action: 'limits' }}>
                        <Field label="Member limit" name="memberLimit" type="number" min={1} defaultValue={limits.members} required />
                        <Field label="Uploaded books (empty for no limit)" name="bookLimit" type="number" min={0} defaultValue={limits.books ?? ''} />
                        <Field label="Upload space in MB" name="storageLimitMb" type="number" min={1} defaultValue={limits.storageMb} required />
                      </ApiForm>
                      <ActionButton action={url} body={{ action: 'close' }} label="Close club" confirm="Close this club for good? Nobody will be able to open it again." danger />
                    </div>
                  </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </AdminPage>
  );
}
