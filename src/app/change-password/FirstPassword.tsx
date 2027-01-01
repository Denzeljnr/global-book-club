'use client';

import { useState } from 'react';
import { Field, Message } from '@/components/Form';
import { api } from '@/lib/api';

export function FirstPassword() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/account/password', { method: 'PUT', body: Object.fromEntries(new FormData(event.currentTarget)) });
      // A full load on purpose: it drops everything cached for the previous session state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign('/dashboard');
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
      <Field label="New password" name="newPassword" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
      <Message error={error} />
      <button className="btn self-start" disabled={busy}>Save new password</button>
    </form>
  );
}
