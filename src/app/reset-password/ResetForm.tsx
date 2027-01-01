'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { ApiForm, Field } from '@/components/Form';

const subscribe = (notify: () => void) => {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
};

/** The token is in the part of the address after "#", which browsers never send to servers. */
export function ResetForm() {
  const token = useSyncExternalStore(subscribe, () => window.location.hash.slice(1), () => null);
  if (token === null) return <p className="hint">Checking your link…</p>;
  if (!token) {
    return (
      <p className="notice notice-error">
        This link is incomplete. <Link href="/forgot-password">Ask for a new one</Link>.
      </p>
    );
  }
  return (
    <ApiForm action="/api/auth/reset-password" submit="Save new password" extra={{ token }}>
      <Field label="New password" name="password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters." />
    </ApiForm>
  );
}
