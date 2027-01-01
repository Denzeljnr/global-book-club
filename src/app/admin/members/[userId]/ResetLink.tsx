'use client';

import { useState } from 'react';
import { Message } from '@/components/Form';
import { api } from '@/lib/api';

export function ResetLink({ userId }: { userId: string }) {
  const [link, setLink] = useState('');
  const [state, setState] = useState<{ error?: string; success?: string }>({});
  return (
    <div className="flex max-w-xl flex-col items-start gap-2">
      <button
        type="button"
        className="btn btn-quiet"
        onClick={async () => {
          try {
            setLink((await api<{ link: string }>(`/api/admin/members/${userId}/reset-link`, { method: 'POST' })).link);
            setState({});
          } catch (failure) {
            setState({ error: (failure as Error).message });
          }
        }}
      >
        Create password reset link
      </button>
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
