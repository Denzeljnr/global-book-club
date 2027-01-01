'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SelectedQuote } from '@/components/chat/useMessages';
import type { MessageDto } from '@/server/services/chat';
import type { Quote } from '@/lib/passage';
import { api } from '@/lib/api';
import { useReaderSettings, useSaveProgress } from './useReaderSettings';
import { ReaderFrame } from './ReaderFrame';
import {
  DiscussButton, PassageMessages, ReturnBanner, SentenceList, sentencesOnScreen, Sheet, showPassage,
  usePassageMarks, useSelection, type Picked,
} from './quoting';

type Props = {
  bookId: string;
  title: string;
  chapters: { order: number; title: string }[];
  initialPosition: string | null;
  group: { id: string; isAdmin: boolean } | null;
  visit: Quote | null;
};

type Place = { order: number; fraction: number };

export default function TextReader({ bookId, title, chapters, initialPosition, group, visit }: Props) {
  const [start] = useState(() => {
    const [order = 0, fraction = 0] = (initialPosition ?? '0').split(':').map(Number);
    return { order: Math.min(order, chapters.length - 1), fraction };
  });
  const settings = useReaderSettings();
  const { save, flush } = useSaveProgress(bookId);
  const linked = visit && visit.chapter !== null && visit.chapter < chapters.length ? visit : null;
  const [order, setOrder] = useState(linked?.chapter ?? start.order);
  // While visiting a quoted passage, this is the reader's own place, which stays saved.
  const [back, setBack] = useState<Place | null>(linked ? start : null);
  const [find, setFind] = useState<{ start: number; length: number } | null>(linked);
  /** Where the reader is, for hiding what lies further on. */
  const [seen, setSeen] = useState({ order: start.order, fraction: start.fraction, bottom: start.fraction });
  const [chatOpen, setChatOpen] = useState(false);
  const [quote, setQuote] = useState<SelectedQuote | null>(null);
  const [sentences, setSentences] = useState<Picked[] | null>(null);
  const article = useRef<HTMLElement>(null);
  const unmark = useRef(() => {});
  const [chapter, setChapter] = useState<{ order: number; html: string } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [contents, setContents] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  /** A place to scroll to once the chapter is shown. */
  const target = useRef<number | null>(linked ? null : start.fraction);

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
    if (!box || back) return;
    const room = box.scrollHeight - box.clientHeight;
    // A chapter that fits on screen counts as read through.
    const fraction = room > 0 ? Math.min(1, box.scrollTop / room) : 1;
    save(`${order}:${fraction.toFixed(4)}`, ((order + fraction) / chapters.length) * 100);
    const bottom = Math.min(1, (box.scrollTop + box.clientHeight) / box.scrollHeight);
    const round = (n: number) => Math.round(n * 50) / 50;
    setSeen((old) => (old.order === order && round(old.bottom) === round(bottom) ? old : { order, fraction, bottom }));
  }, [order, chapters.length, save, back]);

  // Return to the saved place once the text is on screen.
  useEffect(() => {
    const box = scroller.current;
    if (!box || chapter?.order !== order) return;
    const frame = requestAnimationFrame(() => {
      if (find && article.current) {
        unmark.current();
        unmark.current = showPassage(article.current, find.start, find.length);
        setFind(null);
      } else if (target.current !== null) {
        box.scrollTop = target.current * (box.scrollHeight - box.clientHeight);
        target.current = null;
        report();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [chapter, order, report, find]);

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
  // The same object while the text is the same, so that React leaves the marks in place.
  const markup = useMemo(() => ({ __html: chapter?.html ?? '' }), [chapter?.html]);

  const where = chapters[order]?.title ?? '';
  const [picked, clearPicked] = useSelection(() => article.current);
  const marks = usePassageMarks({
    groupId: group?.id ?? null,
    here: { chapter: order, where },
    root: () => article.current,
    content: ready ? chapter.html : null,
    reached: (p) => order < seen.order || (order === seen.order && p.fraction <= seen.bottom),
    refresh: chatOpen,
  });

  function discuss(chosen: Picked) {
    setQuote({ text: chosen.text, start: chosen.start, chapter: order, where });
    setSentences(null);
    clearPicked();
    document.getSelection()?.removeAllRanges();
    setChatOpen(true);
  }

  /** Follows a quote from the chat without moving the saved reading place. */
  function visitPassage(message: MessageDto) {
    const to = message.quote!;
    if (to.bookId !== bookId || to.chapter === null) return;
    const box = scroller.current!;
    const room = box.scrollHeight - box.clientHeight;
    flush();
    setBack((held) => held ?? { order, fraction: room > 0 ? box.scrollTop / room : 1 });
    target.current = null;
    setContents(false);
    setFind({ start: to.start, length: to.length });
    setOrder(to.chapter);
    // On a phone the chat covers the text.
    if (window.matchMedia('(max-width: 1023px)').matches) setChatOpen(false);
  }

  function goBack() {
    const place = back!;
    unmark.current();
    setBack(null);
    target.current = place.fraction;
    setOrder(place.order);
  }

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
      chat={chatOpen}
      onChat={setChatOpen}
      chatExtras={{ quote, onQuoteDone: () => setQuote(null), position: back ? `${back.order}:${back.fraction}` : `${seen.order}:${seen.fraction}`, onGoToPassage: visitPassage }}
      banner={back ? <ReturnBanner onBack={goBack} onStay={() => { setBack(null); target.current = null; }} /> : null}
      tools={
        <>
          <button type="button" className="btn btn-quiet" aria-expanded={contents} onClick={() => setContents(!contents)}>Chapters</button>
          {group ? (
            <>
              <button type="button" className="btn btn-quiet" aria-haspopup="dialog" onClick={() => (picked && !picked.tooLong ? discuss(picked) : setSentences(sentencesOnScreen(article.current!, scroller.current!)))} disabled={!ready} onPointerDown={(e) => e.preventDefault()}>Quote</button>
              <button type="button" className="btn btn-quiet" aria-pressed={marks.on} onClick={marks.toggle}><span>Marks<span className="sr-only"> on discussed passages</span>: {marks.on ? 'on' : 'off'}</span></button>
            </>
          ) : null}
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
        onClick={(e) => marks.activate(e.target)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && marks.activate(e.target)) e.preventDefault();
        }}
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
          <article ref={article} className="book-text" style={{ fontSize: settings.size }} data-testid="chapter" dangerouslySetInnerHTML={markup} />
        ) : (
          <p role="status">Opening the chapter…</p>
        )}
      </div>
      {group ? <DiscussButton picked={picked} onDiscuss={discuss} /> : null}
      {sentences ? (
        <Sheet title="Choose a sentence to discuss" onClose={() => setSentences(null)}>
          <SentenceList sentences={sentences} onPick={discuss} />
        </Sheet>
      ) : null}
      {marks.open ? (
        <Sheet title="About this passage" onClose={marks.close}>
          <PassageMessages passages={marks.open} onDiscussion={() => { marks.close(); setChatOpen(true); }} />
        </Sheet>
      ) : null}
    </ReaderFrame>
  );
}
