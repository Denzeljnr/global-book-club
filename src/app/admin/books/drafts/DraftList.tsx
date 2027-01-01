'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Cover } from '@/components/Cover';
import { Message } from '@/components/Form';
import { api } from '@/lib/api';
import { plural } from '@/lib/plural';

type Item = { id: string; title: string; author: string; coverImage: string | null; genre: string; state: string };

export function DraftList({ drafts }: { drafts: Item[] }) {
  const router = useRouter();
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<{ busy?: boolean; error?: string; success?: string }>({});
  const [refreshing, startTransition] = useTransition();
  const chosen = drafts.filter((d) => checked.has(d.id)).map((d) => d.id);

  async function activate() {
    setState({ busy: true });
    try {
      const { activated } = await api<{ activated: number }>('/api/admin/books/activate', { method: 'POST', body: { ids: chosen } });
      setChecked(new Set());
      setState({ success: `${plural(activated, 'book')} activated.` });
      startTransition(() => router.refresh());
    } catch (error) {
      setState({ error: (error as Error).message });
    }
  }

  return (
    <>
      <Message error={state.error} success={state.success} />
      {!drafts.length ? <p className="mt-3">There are no drafts waiting.</p> : null}
      <ul className="grid gap-x-8 md:grid-cols-2">
        {drafts.map((book) => (
          <li key={book.id} aria-label={book.title} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-3 border-t border-rule py-3">
            <div className="self-start"><Cover book={book} /></div>
            <div className="min-w-0">
              <h2 className="!text-lg [overflow-wrap:anywhere]">{book.title}</h2>
              <p className="hint">{book.author}. {book.genre}. {book.state}.</p>
              <div className="flex flex-wrap items-center gap-x-4">
                <label className="check">
                  <input
                    type="checkbox"
                    checked={checked.has(book.id)}
                    onChange={(e) => {
                      const next = new Set(checked);
                      if (e.target.checked) next.add(book.id);
                      else next.delete(book.id);
                      setChecked(next);
                    }}
                  />
                  Checked
                </label>
                <Link href={`/admin/books/${book.id}`} className="linkish">Edit</Link>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {drafts.length ? (
        <div className="sticky bottom-0 mt-3 border-t border-rule bg-ash py-3">
          <button type="button" className="btn" disabled={!chosen.length || state.busy || refreshing} onClick={activate}>
            Activate {plural(chosen.length, 'checked book')}
          </button>
        </div>
      ) : null}
    </>
  );
}
