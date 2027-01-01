'use client';

import { useState } from 'react';
import { api } from '@/lib/api';

export function Stars({ bookId, title, initial }: { bookId: string; title: string; initial: number | null }) {
  const [stars, setStars] = useState(initial);
  const [status, setStatus] = useState('');

  async function rate(value: number) {
    const before = stars;
    setStars(value);
    try {
      await api(`/api/books/${bookId}/rating`, { method: 'PUT', body: { stars: value } });
      setStatus('Rating saved.');
    } catch (error) {
      setStars(before);
      setStatus((error as Error).message);
    }
  }

  return (
    <fieldset>
      <legend className="hint">{stars ? `Your rating of ${title}` : `Rate ${title}`}</legend>
      <div className="flex">
        {[1, 2, 3, 4, 5].map((value) => (
          <label key={value} className="relative flex h-11 w-11 cursor-pointer items-center justify-center text-2xl">
            <input
              type="radio"
              name={`stars-${bookId}`}
              className="peer absolute inset-0 cursor-pointer opacity-0"
              checked={stars === value}
              onChange={() => rate(value)}
              aria-label={`${value} star${value > 1 ? 's' : ''}`}
            />
            <span aria-hidden className={`rounded peer-focus-visible:outline-3 peer-focus-visible:outline-walnut ${value <= (stars ?? 0) ? 'text-walnut' : 'text-muted'}`}>
              {value <= (stars ?? 0) ? '★' : '☆'}
            </span>
          </label>
        ))}
      </div>
      <p aria-live="polite" className="hint">{status}</p>
    </fieldset>
  );
}
