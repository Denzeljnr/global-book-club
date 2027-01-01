'use client';

import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Message } from './Form';

type Values = { genreIds: string[]; readingFrequency: string; format: string; favourites: string };

const FREQUENCY = [
  ['casual', 'Casual', 'A few pages when I can'],
  ['moderate', 'Moderate', 'Most days'],
  ['heavy', 'Heavy', 'I finish several books a month'],
] as const;

const STEPS = ['Which genres do you like?', 'How much do you read?', 'How do you like to read?', 'Any favourites?'];

/** One question at a time for new members; all at once on the Profile page. */
export function PreferencesForm({
  genres,
  initial,
  stepped,
}: {
  genres: { id: string; name: string }[];
  initial?: Values;
  stepped: boolean;
}) {
  const [values, setValues] = useState<Values>(initial ?? { genreIds: [], readingFrequency: '', format: 'digital', favourites: '' });
  const [step, setStep] = useState(0);
  const [state, setState] = useState<{ busy?: boolean; error?: string; success?: string }>({});
  const heading = useRef<HTMLLegendElement>(null);
  const set = (patch: Partial<Values>) => {
    setValues((v) => ({ ...v, ...patch }));
    setState({});
  };
  const problem = (index: number) =>
    index === 0 && !values.genreIds.length
      ? 'Choose at least one genre.'
      : index === 1 && !values.readingFrequency
        ? 'Choose how much you read.'
        : '';

  function go(to: number) {
    setStep(to);
    setState({});
    requestAnimationFrame(() => heading.current?.focus());
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const error = problem(stepped ? step : 0) || (stepped ? '' : problem(1));
    if (error) return setState({ error });
    if (stepped && step < STEPS.length - 1) return go(step + 1);
    setState({ busy: true });
    try {
      const result = await api<{ next: string }>('/api/preferences', { method: 'PUT', body: values });
      if (stepped) window.location.assign(result.next);
      else setState({ success: 'Preferences saved. They apply from the next read.' });
    } catch (failure) {
      setState({ error: (failure as Error).message });
    }
  }

  const group = (index: number, children: React.ReactNode) =>
    !stepped || step === index ? (
      <fieldset>
        <legend ref={stepped ? heading : undefined} tabIndex={-1} className={`mb-2 font-serif font-semibold ${stepped ? 'text-2xl' : 'text-lg'}`}>
          {STEPS[index]}
        </legend>
        {children}
      </fieldset>
    ) : null;

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-6" noValidate>
      {stepped ? <p className="hint" aria-live="polite">Question {step + 1} of {STEPS.length}</p> : null}
      {group(0,
        <div className="grid gap-x-6 sm:grid-cols-2">
          {genres.map((genre) => (
            <label key={genre.id} className="check">
              <input
                type="checkbox"
                checked={values.genreIds.includes(genre.id)}
                onChange={(e) =>
                  set({ genreIds: e.target.checked ? [...values.genreIds, genre.id] : values.genreIds.filter((id) => id !== genre.id) })
                }
              />
              {genre.name}
            </label>
          ))}
        </div>,
      )}
      {group(1,
        FREQUENCY.map(([value, label, detail]) => (
          <label key={value} className="check">
            <input type="radio" name="frequency" checked={values.readingFrequency === value} onChange={() => set({ readingFrequency: value })} />
            <span><strong>{label}</strong>: {detail}</span>
          </label>
        )),
      )}
      {group(2,
        <>
          <label className="check">
            <input type="radio" name="format" checked={values.format === 'digital'} onChange={() => set({ format: 'digital' })} />
            Digital books
          </label>
          <label className="check">
            <input type="radio" name="format" checked={values.format === 'physical'} onChange={() => set({ format: 'physical' })} />
            Physical books
          </label>
          <p className="hint">Physical books are not available yet. If you choose them, you will still get digital copies for now.</p>
        </>,
      )}
      {group(3,
        <div className="field">
          <label htmlFor="favourites">Books or authors you love (optional)</label>
          <textarea id="favourites" className="input" rows={3} maxLength={500} value={values.favourites} onChange={(e) => set({ favourites: e.target.value })} />
        </div>,
      )}
      <Message error={state.error} success={state.success} />
      <div className="flex flex-wrap gap-3">
        {stepped && step > 0 ? (
          <button type="button" className="btn btn-quiet" onClick={() => go(step - 1)}>Back</button>
        ) : null}
        <button type="submit" className="btn" disabled={state.busy}>
          {state.busy ? 'Saving…' : stepped ? (step < STEPS.length - 1 ? 'Next' : 'Finish') : 'Save preferences'}
        </button>
      </div>
    </form>
  );
}
