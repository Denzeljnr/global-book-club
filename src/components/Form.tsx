'use client';

import { useId, useState } from 'react';
import { api } from '@/lib/api';

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; hint?: string };

export function Field({ label, hint, name, ...input }: FieldProps) {
  // Its own id, because the same form can appear many times on a page.
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={name} className="input" aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint ? <span id={`${id}-hint`} className="hint">{hint}</span> : null}
    </div>
  );
}

export function Message({ error, success }: { error?: string; success?: string }) {
  return (
    <div aria-live="polite">
      {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
      {success ? <p className="notice">{success}</p> : null}
    </div>
  );
}

/** A form that sends its fields as JSON. Follows `next` from the response if there is one. */
export function ApiForm({
  action,
  method = 'POST',
  submit,
  extra,
  danger = false,
  resetOnSuccess = false,
  children,
}: {
  action: string;
  method?: string;
  submit: string;
  extra?: Record<string, unknown>;
  danger?: boolean;
  resetOnSuccess?: boolean;
  children: React.ReactNode;
}) {
  const [state, setState] = useState<{ busy?: boolean; error?: string; success?: string }>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setState({ busy: true });
    try {
      const body = { ...Object.fromEntries(new FormData(form)), ...extra };
      const result = await api<{ next?: string; message?: string }>(action, { method, body });
      if (result.next) {
        window.location.assign(result.next);
        return;
      }
      if (resetOnSuccess) form.reset();
      setState({ success: result.message ?? 'Saved.' });
    } catch (error) {
      setState({ error: (error as Error).message });
    }
  }

  return (
    // method="post" keeps passwords out of the address bar if the script has not loaded yet.
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4">
      {children}
      <Message error={state.error} success={state.success} />
      <button type="submit" className={`btn self-start ${danger ? 'btn-danger' : ''}`} disabled={state.busy}>
        {state.busy ? 'Working…' : submit}
      </button>
    </form>
  );
}
