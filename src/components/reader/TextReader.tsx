'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useReaderSettings, useSaveProgress } from './useReaderSettings';
import { ReaderFrame } from './ReaderFrame';

type Props = {
  bookId: string;
  title: string;
  chapters: { order: number; title: string }[];
  initialPosition: string | null;
  group: { id: string; isAdmin: boolean } | null;
};

export default function TextReader({ bookId, title, chapters, initialPosition, group }: Props) {
  const [start] = useState(() => {
    const [order = 0, fraction = 0] = (initialPosition ?? '0').split(':').map(Number);
    return { order: Math.min(order, chapters.length - 1), fraction };
  });
  const settings = useReaderSettings();
  const { save, flush } = useSaveProgress(bookId);
  const [order, setOrder] = useState(start.order);
  const [chapter, setChapter] = useState<{ order: number; html: string } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [contents, setContents] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const target = useRef(start.fraction);

  useEffect(() => {
    const abort = new AbortController();
    api<{ order: number; html: string }>(`/api/books/${bookId}/chapters/${order}`, { signal: abort.signal })
      .then((data) => {
        setChapter(data);
        setError('');
      })
      .catch((failure: Error) => !abort.signal.aborted && setError(failure.message));
    return () => abort.abort();
  }, [bookId, order, attempt]);

  const report = useCallback(() => {
    const box = scroller.current;
    if (!box) return;
    const room = box.scrollHeight - box.clientHeight;
    const fraction = room > 0 ? Math.min(1, box.scrollTop / room) : 0;
    save(`${order}:${fraction.toFixed(4)}`, ((order + (room > 0 ? fraction : 1)) / chapters.length) * 100);
  }, [order, chapters.length, save]);

  // Return to the saved place once the text is on screen.
  useEffect(() => {
    const box = scroller.current;
    if (!box || chapter?.order !== order) return;
    const frame = requestAnimationFrame(() => {
      box.scrollTop = target.current * (box.scrollHeight - box.clientHeight);
      target.current = 0;
      report();
    });
    return () => cancelAnimationFrame(frame);
  }, [chapter, order, report]);

  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  const go = (next: number) => {
    target.current = 0;
    setOrder(next);
    setContents(false);
  };
  const ready = chapter?.order === order;

  const navigation = (
    <div className="flex items-center justify-between gap-2">
      <button type="button" className="btn btn-quiet" disabled={order === 0} onClick={() => go(order - 1)}>Previous</button>
      <span className="text-sm">{order + 1} of {chapters.length}</span>
      <button type="button" className="btn btn-quiet" disabled={order >= chapters.length - 1} onClick={() => go(order + 1)}>Next</button>
    </div>
  );

  return (
    <ReaderFrame
      title={title}
      theme={settings.theme}
      group={group}
      footer={navigation}
      tools={
        <>
          <button type="button" className="btn btn-quiet" aria-expanded={contents} onClick={() => setContents(!contents)}>Chapters</button>
          <button type="button" className="btn btn-quiet" aria-label="Smaller text" onClick={() => settings.changeSize(-2)}>A−</button>
          <button type="button" className="btn btn-quiet" aria-label="Larger text" onClick={() => settings.changeSize(2)}>A+</button>
          <label className="flex items-center gap-2">
            <span className="sr-only">Page colour</span>
            <select className="input !w-auto" value={settings.theme} onChange={(e) => settings.chooseTheme(e.target.value as typeof settings.theme)}>
              {settings.themes.map((theme) => (
                <option key={theme} value={theme}>{theme[0]!.toUpperCase() + theme.slice(1)}</option>
              ))}
            </select>
          </label>
        </>
      }
    >
      {contents ? (
        <nav aria-label="Chapters" className="w-full overflow-y-auto border-r border-(--edge) p-3 md:w-72 md:flex-none">
          <ol>
            {chapters.map((c) => (
              <li key={c.order}>
                <button type="button" className={`linkish w-full text-left ${c.order === order ? 'font-bold' : ''}`} aria-current={c.order === order} onClick={() => go(c.order)}>
                  {c.title}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <div
        ref={scroller}
        onScroll={() => ready && report()}
        tabIndex={0}
        aria-label="Book text"
        className={`min-w-0 flex-1 overflow-y-auto px-5 py-4 ${contents ? 'max-md:hidden' : ''}`}
      >
        {error ? (
          <p className="notice notice-error text-ink" role="alert">
            {error} <button type="button" className="linkish" onClick={() => setAttempt(attempt + 1)}>Try again</button>
          </p>
        ) : ready ? (
          // The HTML was sanitised on the server when the file was uploaded.
          <article className="book-text" style={{ fontSize: settings.size }} data-testid="chapter" dangerouslySetInnerHTML={{ __html: chapter.html }} />
        ) : (
          <p role="status">Opening the chapter…</p>
        )}
      </div>
    </ReaderFrame>
  );
}
