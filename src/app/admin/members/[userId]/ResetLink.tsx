'use client';

import { useState } from 'react';
import { Message } from '@/components/Form';
import { api } from '@/lib/api';

export function ResetLink({ userId }: { userId: string }) {
  const [link, setLink] = useState('');
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ error?: string; success?: string }>({});
  return (
    <div className="flex max-w-xl flex-col items-start gap-2">
      {asking ? (
        <form
          className="notice flex w-full flex-col items-start gap-2"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            try {
              const made = await api<{ link: string }>(`/api/admin/members/${userId}/reset-link`, { method: 'POST', body: { reason, confirm: true } });
              setLink(made.link);
              setState({});
              setReason('');
              setAsking(false);
            } catch (failure) {
              setState({ error: (failure as Error).message });
            } finally {
              setBusy(false);
            }
          }}
        >
          <p>This link lets whoever holds it into the account. The member will be told, and your reason is kept in the audit log.</p>
          <label htmlFor="reset-reason" className="label">Reason for the link</label>
          <textarea id="reset-reason" className="input" rows={2} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn" disabled={busy}>{busy ? 'Working…' : 'Yes, create the link'}</button>
            <button type="button" className="btn btn-quiet" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn btn-quiet" onClick={() => { setLink(''); setState({}); setAsking(true); }}>
          Create password reset link
        </button>
      )}
      {link ? (
        <>
          <label htmlFor="reset-link" className="label">One-time link, valid for one hour. Send it to the member privately.</label>
          <input id="reset-link" className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
          <button type="button" className="linkish" onClick={() => navigator.clipboard.writeText(link).then(() => setState({ success: 'Copied.' }))}>
            Copy link
          </button>
        </>
      ) : null}
      <Message {...state} />
    </div>
  );
}
