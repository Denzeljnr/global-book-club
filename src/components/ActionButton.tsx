'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Message } from './Form';

/** A button for one API call, with an optional confirmation step. */
export function ActionButton({
  action,
  method = 'POST',
  body,
  label,
  confirm,
  done,
  goTo,
  quiet = false,
  danger = false,
}: {
  action: string;
  method?: string;
  body?: unknown;
  label: string;
  confirm?: string;
  done?: string;
  goTo?: string;
  quiet?: boolean;
  danger?: boolean;
}) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ error?: string; success?: string }>({});

  async function run() {
    setBusy(true);
    setResult({});
    try {
      await api(action, { method, body });
      if (goTo) router.push(goTo);
      router.refresh();
      setResult({ success: done });
      setAsking(false);
    } catch (error) {
      setResult({ error: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const style = `btn ${quiet ? 'btn-quiet' : ''} ${danger ? 'btn-danger' : ''}`;
  return (
    <div className="flex flex-col items-start gap-2">
      {asking ? (
        <div className="notice flex flex-col gap-2" role="group" aria-label="Confirm">
          <p>{confirm}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`btn ${danger ? 'btn-danger' : ''}`} disabled={busy} onClick={run} autoFocus>
              {busy ? 'Working…' : `Yes, ${label.toLowerCase()}`}
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className={style} disabled={busy} onClick={() => (confirm ? setAsking(true) : run())}>
          {label}
        </button>
      )}
      <Message {...result} />
    </div>
  );
}
