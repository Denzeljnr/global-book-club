'use client';

import { useEffect, useState } from 'react';

/** The first time a reader sees a new book, its cover opens once. Never in the way, and skippable. */
export function NewBook({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    const key = `gbc-seen:${id}`;
    if (window.localStorage.getItem(key)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      window.localStorage.setItem(key, '1');
      return;
    }
    const frame = requestAnimationFrame(() => {
      window.localStorage.setItem(key, '1');
      setOpening(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [id]);

  useEffect(() => {
    if (!opening) return;
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpening(false);
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [opening]);

  if (!opening) return <>{children}</>;
  return (
    <div>
      <div className="opening" onClick={() => setOpening(false)}>
        <div className="leaf-inside" aria-hidden="true">
          <p className="italic">Your new book</p>
          <p className="mt-1 font-semibold">{title}</p>
        </div>
        <div className="door" onAnimationEnd={() => setOpening(false)}>{children}</div>
      </div>
      <button type="button" className="linkish mx-auto" onClick={() => setOpening(false)}>Skip</button>
    </div>
  );
}
