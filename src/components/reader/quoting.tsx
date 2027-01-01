'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { collapse, positionIn, QUOTE_MAX, squash, wrapPassage } from '@/lib/passage';

/** The chapter or page on screen, as a quote records it. */
export type Here = { chapter?: number; page?: number; where: string };
export type Picked = { text: string; start: number; tooLong: boolean };

/** What the reader has selected inside the book text, if anything. */
export function useSelection(root: () => HTMLElement | null) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const rootRef = useRef(root);
  useEffect(() => {
    rootRef.current = root;
  });
  useEffect(() => {
    const changed = () => {
      const selection = document.getSelection();
      const element = rootRef.current();
      // A press on the Discuss button must not lose the selection it is about.
      if (document.activeElement?.closest('[data-quoting]')) return;
      if (!element || !selection || selection.isCollapsed || !selection.rangeCount) return setPicked(null);
      const range = selection.getRangeAt(0);
      if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return setPicked(null);
      const text = collapse(selection.toString());
      setPicked(text ? { text, start: positionIn(element, range.startContainer, range.startOffset), tooLong: text.length > QUOTE_MAX } : null);
    };
    document.addEventListener('selectionchange', changed);
    return () => document.removeEventListener('selectionchange', changed);
  }, []);
  return [picked, () => setPicked(null)] as const;
}

/**
 * A small button at the foot of the text while something is selected. It stays clear of the
 * phone's own copy menu, which appears next to the selection.
 */
export function DiscussButton({ picked, onDiscuss }: { picked: Picked | null; onDiscuss: (picked: Picked) => void }) {
  if (!picked) return null;
  return (
    <div className="discuss-bar" data-quoting>
      {picked.tooLong ? (
        <p role="status" className="notice text-ink">Select up to {QUOTE_MAX} characters to discuss.</p>
      ) : (
        <button type="button" className="btn" onPointerDown={(e) => e.preventDefault()} onClick={() => onDiscuss(picked)}>Discuss</button>
      )}
    </div>
  );
}

const shorten = (sentence: string) =>
  sentence.length <= QUOTE_MAX ? sentence : sentence.slice(0, sentence.lastIndexOf(' ', QUOTE_MAX) || QUOTE_MAX);

/** The sentences currently on screen, for choosing one without selecting text. */
export function sentencesOnScreen(root: HTMLElement, view: HTMLElement): Picked[] {
  const box = view.getBoundingClientRect();
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  const blocks = [...root.querySelectorAll<HTMLElement>('p, li, h1, h2, h3, h4, dd, dt, pre, td')];
  const found: Picked[] = [];
  for (const block of blocks.length ? blocks : [root]) {
    const rect = block.getBoundingClientRect();
    if (rect.bottom < box.top || rect.top > box.bottom) continue;
    const before = positionIn(root, block, 0);
    const text = block.textContent ?? '';
    for (const { segment, index } of segmenter.segment(text)) {
      const sentence = collapse(segment);
      if (sentence.length > 1) found.push({ text: shorten(sentence), start: before + squash(text.slice(0, index)).length, tooLong: false });
      if (found.length >= 40) return found;
    }
  }
  return found;
}

/** A modal list; the browser keeps focus inside it and closes it with Escape. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog ref={dialog} className="sheet-dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="!text-lg">{title}</h2>
        <button type="button" className="btn btn-quiet" onClick={onClose}>Close</button>
      </div>
      {children}
    </dialog>
  );
}

export function SentenceList({ sentences, onPick }: { sentences: Picked[]; onPick: (picked: Picked) => void }) {
  if (!sentences.length) return <p>There is no text on screen to quote.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {sentences.map((sentence) => (
        <li key={sentence.start}>
          <button type="button" className="reply-quote font-serif !text-base !text-ink" onClick={() => onPick(sentence)}>{sentence.text}</button>
        </li>
      ))}
    </ul>
  );
}

export type Discussed = {
  messageId: string;
  start: number;
  length: number;
  fraction: number;
  author: string | null;
  content: string;
  isSpoiler: boolean;
};

const MARKS = 'reader-marks';

/** Underlines the passages the group has discussed, leaving out those not yet reached. */
export function usePassageMarks(options: {
  groupId: string | null;
  here: Here;
  /** The element holding the text, and a value that changes whenever its content is replaced. */
  root: () => HTMLElement | null;
  content: string | null;
  reached: (passage: Discussed) => boolean;
  /** Changes when the chat does, so new passages appear. */
  refresh: unknown;
}) {
  const { groupId, here, content, refresh } = options;
  const [on, setOn] = useState(() => window.localStorage.getItem(MARKS) !== 'off');
  const [passages, setPassages] = useState<Discussed[]>([]);
  const [open, setOpen] = useState<Discussed[] | null>(null);
  const query = here.page ? `page=${here.page}` : `chapter=${here.chapter}`;

  useEffect(() => {
    if (!groupId) return;
    let stopped = false;
    const load = () =>
      api<{ passages: Discussed[] }>(`/api/groups/${groupId}/passages?${query}`)
        .then((data) => {
          if (!stopped) setPassages((old) => (JSON.stringify(old) === JSON.stringify(data.passages) ? old : data.passages));
        })
        .catch(() => {});
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), 10_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [groupId, query, refresh]);

  const shown = on ? passages.filter(options.reached) : [];
  const key = shown.map((p) => `${p.messageId}:${p.start}`).join();
  const latest = useRef({ shown, options });
  useEffect(() => {
    latest.current = { shown, options };
  });

  useEffect(() => {
    const element = latest.current.options.root();
    if (!element || content === null) return;
    const marks: HTMLElement[] = [];
    for (const passage of latest.current.shown) {
      let first = true;
      marks.push(
        ...wrapPassage(element, passage.start, passage.length, () => {
          const span = document.createElement('span');
          span.className = 'passage-mark';
          span.dataset.message = passage.messageId;
          if (first) {
            span.tabIndex = 0;
            span.setAttribute('role', 'button');
            span.setAttribute('aria-description', 'Discussed passage. Press Enter to see the messages.');
          }
          first = false;
          return span;
        }),
      );
    }
    return () => {
      for (const mark of marks) {
        const parent = mark.parentNode;
        mark.replaceWith(...mark.childNodes);
        parent?.normalize();
      }
    };
  }, [key, content]);

  /** Handles clicks and Enter on the text; true if a marked passage was opened. */
  const activate = useCallback(
    (target: EventTarget) => {
      let element = (target as HTMLElement).closest?.<HTMLElement>('.passage-mark');
      // A selection being made is not a tap on the mark.
      if (!element || !document.getSelection()?.isCollapsed) return false;
      const ids = new Set<string>();
      for (; element; element = element.parentElement?.closest<HTMLElement>('.passage-mark') ?? null) ids.add(element.dataset.message!);
      setOpen(passages.filter((p) => ids.has(p.messageId)));
      return true;
    },
    [passages],
  );

  return {
    on,
    toggle() {
      window.localStorage.setItem(MARKS, on ? 'off' : 'on');
      setOn(!on);
    },
    open,
    close: () => setOpen(null),
    activate,
  };
}

export function PassageMessages({ passages, onDiscussion }: { passages: Discussed[]; onDiscussion: () => void }) {
  return (
    <>
      <ul className="flex flex-col gap-2">
        {passages.map((p) => (
          <li key={p.messageId} className="sheet !p-2">
            <strong>{p.author ?? 'Former member'}</strong>
            <p className="whitespace-pre-wrap">{p.isSpoiler ? <em>Spoiler. Open the discussion to show it.</em> : p.content || <em>Shared without a comment.</em>}</p>
          </li>
        ))}
      </ul>
      <button type="button" className="btn mt-3" onClick={onDiscussion}>Open discussion</button>
    </>
  );
}

/** Scrolls to a passage and marks it for a few seconds. Returns how to remove the mark. */
export function showPassage(root: HTMLElement, start: number, length: number): () => void {
  const marks = wrapPassage(root, start, length, () => {
    const span = document.createElement('span');
    span.className = 'passage-found';
    return span;
  });
  marks[0]?.scrollIntoView({ block: 'center' });
  const clear = () => {
    for (const mark of marks) {
      const parent = mark.parentNode;
      if (!parent) continue;
      mark.replaceWith(...mark.childNodes);
      parent.normalize();
    }
  };
  const timer = setTimeout(clear, 4000);
  return () => {
    clearTimeout(timer);
    clear();
  };
}

export function ReturnBanner({ onBack, onStay }: { onBack: () => void; onStay: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-(--edge) px-3 py-2" role="region" aria-label="Visiting a quoted passage">
      <p className="text-sm">Your reading place has not moved.</p>
      <button type="button" className="btn" onClick={onBack}>Back to where I was</button>
      <button type="button" className="btn btn-quiet" onClick={onStay}>Read on from here</button>
    </div>
  );
}
