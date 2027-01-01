'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Message } from '@/components/Form';
import { api } from '@/lib/api';
import { plural } from '@/lib/plural';

type PreviewData = {
  memberCount: number;
  groups: { title: string; members: string[] }[];
  repeats: { member: string; title: string }[];
};

export function Preview() {
  const [data, setData] = useState<PreviewData | null>(null);
  const [error, setError] = useState('');
  return (
    <div>
      <button
        type="button"
        className="btn btn-quiet"
        onClick={async () => {
          try {
            setData(await api<PreviewData>('/api/admin/cycles/preview'));
            setError('');
          } catch (failure) {
            setError((failure as Error).message);
          }
        }}
      >
        Preview assignments
      </button>
      <Message error={error} />
      {data ? (
        <div className="sheet mt-3" data-testid="preview">
          <p className="font-semibold">{plural(data.memberCount, 'reader')}, {plural(data.groups.length, 'group')}</p>
          <ul className="mt-2">
            {data.groups.map((group, i) => (
              <li key={i} className="border-t border-rule py-2">
                <strong>{group.title}</strong>: {group.members.join(', ')}
              </li>
            ))}
          </ul>
          {data.repeats.map((r, i) => (
            <p key={i} className="notice mt-2">{r.member} has read every book and would repeat {r.title}.</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function Settings({ automaticCycles, maxGroupSize }: { automaticCycles: boolean; maxGroupSize: number }) {
  const router = useRouter();
  const [state, setState] = useState<{ error?: string; success?: string }>({});
  async function save(body: object) {
    try {
      await api('/api/admin/settings', { method: 'PATCH', body });
      setState({ success: 'Saved.' });
      router.refresh();
    } catch (failure) {
      setState({ error: (failure as Error).message });
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <label className="check">
        <input type="checkbox" defaultChecked={automaticCycles} onChange={(e) => save({ automaticCycles: e.target.checked })} />
        Start each new read automatically when one ends
      </label>
      <form
        method="post"
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save({ maxGroupSize: Number(new FormData(event.currentTarget).get('maxGroupSize')) });
        }}
      >
        <div className="field">
          <label htmlFor="maxGroupSize">Largest group size</label>
          <input id="maxGroupSize" name="maxGroupSize" type="number" min={3} max={100} defaultValue={maxGroupSize} className="input !w-28" />
        </div>
        <button className="btn btn-quiet">Save size</button>
      </form>
      <Message {...state} />
    </div>
  );
}
