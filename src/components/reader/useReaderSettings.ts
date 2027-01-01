'use client';

import { useCallback, useRef, useState } from 'react';

export type Theme = 'light' | 'sepia' | 'dark';
const THEMES: Theme[] = ['light', 'sepia', 'dark'];

const stored = (key: string) => (typeof window === 'undefined' ? null : window.localStorage.getItem(key));

/** Whether the site is showing its evening colours, so a first read opens to match. */
function evening(): boolean {
  if (typeof window === 'undefined') return false;
  const chosen = document.documentElement.dataset.theme;
  return chosen === 'dark' || (chosen === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

/** Display choices stay on this device. Readers are only rendered in the browser. */
export function useReaderSettings() {
  const [theme, setTheme] = useState<Theme>(() => THEMES.find((t) => t === stored('reader-theme')) ?? (evening() ? 'dark' : 'light'));
  const [size, setSize] = useState(() => Math.min(28, Math.max(14, Number(stored('reader-size')) || 19)));
  return {
    theme,
    size,
    themes: THEMES,
    chooseTheme(next: Theme) {
      setTheme(next);
      window.localStorage.setItem('reader-theme', next);
    },
    changeSize(step: number) {
      const next = Math.min(28, Math.max(14, size + step));
      setSize(next);
      window.localStorage.setItem('reader-size', String(next));
    },
  };
}

/** Saves the reading position shortly after it stops changing, and when the page is left. */
export function useSaveProgress(bookId: string) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef<{ position: string; percent: number } | null>(null);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const body = latest.current;
    latest.current = null;
    if (body) {
      void fetch(`/api/books/${bookId}/progress`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        keepalive: true,
      });
    }
  }, [bookId]);
  const save = useCallback(
    (position: string, percent: number) => {
      latest.current = { position, percent: Math.min(100, Math.max(0, Math.round(percent))) };
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, 600);
    },
    [flush],
  );
  return { save, flush };
}
