'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';

export type Choice = { name: string; label: string; options: readonly (readonly [string, string])[]; value: string };
export type DateField = { name: string; label: string; type: 'date' | 'month'; value: string };

const DELAY = 300;

/**
 * Search box, filters and sorting for a list. Results come from the server as you type, and the
 * choices are kept in the page address so that refresh and Back show the same list.
 */
export function ListFilters({
  search,
  q = '',
  choices = [],
  dates = [],
  prefix = '',
}: {
  search?: string;
  q?: string;
  choices?: Choice[];
  dates?: DateField[];
  prefix?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const id = useId();
  const [busy, startTransition] = useTransition();
  const fields = [...choices, ...dates];
  const fromServer = () => ({ q, ...Object.fromEntries(fields.map((f) => [f.name, f.value])) });
  const [values, setValues] = useState<Record<string, string>>(fromServer);
  // If the address changes by other means (a menu link, say), show what it now says.
  const address = useSearchParams().toString();
  const [seen, setSeen] = useState(address);
  const [sent, setSent] = useState(address);
  if (address !== seen) {
    setSeen(address);
    if (address !== sent) {
      setSent(address);
      setValues(fromServer());
    }
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply(next: Record<string, string>) {
    const params = new URLSearchParams(window.location.search);
    const put = (name: string, value: string) => (value ? params.set(prefix + name, value) : params.delete(prefix + name));
    const text = next.q!.trim();
    // Email addresses never go in the address.
    const hidden = text.includes('@');
    if (hidden) document.cookie = `gbc_find${prefix}=${encodeURIComponent(text)}; path=${pathname}; max-age=3600; samesite=strict`;
    put('q', hidden ? '' : text);
    put('e', hidden ? '1' : '');
    // A filter at its first choice is left out of the address.
    for (const choice of choices) put(choice.name, next[choice.name] === choice.options[0]![0] ? '' : next[choice.name]!);
    for (const date of dates) put(date.name, next[date.name]!);
    put('page', '');
    const query = params.toString();
    setSent(query);
    const url = query ? `${pathname}?${query}` : pathname;
    startTransition(() => {
      // A different hidden search leaves the address the same, so ask again.
      if (url === pathname + window.location.search) router.refresh();
      else router.replace(url, { scroll: false });
    });
  }

  function change(name: string, value: string, wait = 0) {
    const next = { ...values, [name]: value };
    setValues(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => apply(next), wait);
  }

  const dirty = values.q !== '' || choices.some((c) => values[c.name] !== c.options[0]![0]) || dates.some((d) => values[d.name]);
  return (
    // Not a form: there is nothing to submit, and so nothing can put the text in the address.
    <div role="search" className="filters" aria-busy={busy}>
      {search ? (
        <div className="field filters-search">
          <label htmlFor={`${id}q`}>{search}</label>
          <input id={`${id}q`} type="search" className="input" autoComplete="off" maxLength={100} value={values.q} onChange={(e) => change('q', e.target.value, DELAY)} />
        </div>
      ) : null}
      {choices.map((choice) => (
        <div key={choice.name} className="field">
          <label htmlFor={id + choice.name}>{choice.label}</label>
          <select id={id + choice.name} className="input" value={values[choice.name]} onChange={(e) => change(choice.name, e.target.value)}>
            {choice.options.map(([value, text]) => (
              <option key={value} value={value}>{text}</option>
            ))}
          </select>
        </div>
      ))}
      {dates.map((date) => (
        <div key={date.name} className="field">
          <label htmlFor={id + date.name}>{date.label}</label>
          <input id={id + date.name} type={date.type} className="input" value={values[date.name]} onChange={(e) => change(date.name, e.target.value, DELAY)} />
        </div>
      ))}
      {dirty ? (
        <button
          type="button"
          className="btn btn-quiet self-end"
          onClick={() => {
            const empty = {
              q: '',
              ...Object.fromEntries(choices.map((c) => [c.name, c.options[0]![0]])),
              ...Object.fromEntries(dates.map((d) => [d.name, ''])),
            };
            clearTimeout(timer.current);
            setValues(empty);
            apply(empty);
          }}
        >
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
