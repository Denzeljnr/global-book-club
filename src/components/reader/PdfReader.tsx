'use client';

import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useReaderSettings, useSaveProgress } from './useReaderSettings';
import { ReaderFrame } from './ReaderFrame';
import {
  DiscussButton, PassageMessages, ReturnBanner, SentenceList, sentencesOnScreen, Sheet, showPassage,
  usePassageMarks, useSelection, type Picked,
} from './quoting';
import type { SelectedQuote } from '@/components/chat/useMessages';
import type { MessageDto } from '@/server/services/chat';
import type { Quote } from '@/lib/passage';

type Props = { bookId: string; title: string; initialPosition: string | null; group: { id: string; isAdmin: boolean } | null; visit: Quote | null };

export default function PdfReader({ bookId, title, initialPosition, group, visit }: Props) {
  const settings = useReaderSettings();
  const { save, flush } = useSaveProgress(bookId);
  const [document_, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [saved] = useState(() => Math.max(1, Number(initialPosition?.split(':')[0]) || 1));
  const linked = visit?.page ? visit : null;
  const [page, setPage] = useState(linked?.page ?? saved);
  // While visiting a quoted passage, this is the reader's own page, which stays saved.
  const [back, setBack] = useState<number | null>(linked ? saved : null);
  const [find, setFind] = useState<{ start: number; length: number } | null>(linked);
  /** The number of the page whose text is selectable, or 0. */
  const [drawn, setDrawn] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [quote, setQuote] = useState<SelectedQuote | null>(null);
  const [sentences, setSentences] = useState<Picked[] | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const unmark = useRef(() => {});
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let destroy = () => {};
    let stopped = false;
    (async () => {
      const pdfjs = await import('pdfjs-dist');
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
      // The address redirects to a signed one that expires quickly, so the file is fetched in one go.
      const task = pdfjs.getDocument({ url: `/api/books/${bookId}/file?view=1`, disableRange: true, disableStream: true });
      destroy = () => void task.destroy();
      const loaded = await task.promise;
      if (!stopped) {
        setDocument(loaded);
        setPage((current) => Math.min(current, loaded.numPages));
      }
    })().catch(() => !stopped && setError('The PDF could not be opened. Check your connection and reload.'));
    return () => {
      stopped = true;
      destroy();
      flush();
    };
  }, [bookId, flush]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!document_ || !width || !canvas.current) return;
    let cancel = () => {};
    let stopped = false;
    (async () => {
      const current = await document_.getPage(page);
      if (stopped || !canvas.current) return;
      const scale = (Math.min(width, 850) / current.getViewport({ scale: 1 }).width) * zoom;
      const viewport = current.getViewport({ scale });
      const ratio = window.devicePixelRatio || 1;
      const target = canvas.current;
      target.width = Math.floor(viewport.width * ratio);
      target.height = Math.floor(viewport.height * ratio);
      target.style.width = `${Math.floor(viewport.width)}px`;
      target.style.height = `${Math.floor(viewport.height)}px`;
      const task = current.render({ canvas: target, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
      cancel = () => task.cancel();
      await task.promise;
      // The text over the picture, for selecting and quoting. Some PDFs have none.
      const text = layer.current;
      if (stopped || !text) return;
      text.replaceChildren();
      text.style.setProperty('--total-scale-factor', String(scale));
      text.style.width = target.style.width;
      text.style.height = target.style.height;
      const { TextLayer } = await import('pdfjs-dist');
      await new TextLayer({ textContentSource: current.streamTextContent(), container: text, viewport }).render();
      if (!stopped) setDrawn(page);
    })().catch((failure: Error) => {
      if (failure.name !== 'RenderingCancelledException') setError('This page could not be shown.');
    });
    return () => {
      stopped = true;
      cancel();
      setDrawn(0);
    };
  }, [document_, page, width, zoom]);

  useEffect(() => {
    if (document_ && back === null) save(String(page), (page / document_.numPages) * 100);
  }, [document_, page, back, save]);

  useEffect(() => {
    if (!find || drawn !== page || !layer.current) return;
    unmark.current();
    unmark.current = showPassage(layer.current, find.start, find.length);
    const frame = requestAnimationFrame(() => setFind(null));
    return () => cancelAnimationFrame(frame);
  }, [find, drawn, page]);

  const where = `Page ${page}`;
  const [picked, clearPicked] = useSelection(() => layer.current);
  const marks = usePassageMarks({
    groupId: group?.id ?? null,
    here: { page, where },
    root: () => layer.current,
    content: drawn === page ? `${page}:${zoom}:${width}` : null,
    reached: () => page <= (back ?? page),
    refresh: chatOpen,
  });

  function discuss(chosen: Picked) {
    setQuote({ text: chosen.text, start: chosen.start, page, where });
    setSentences(null);
    clearPicked();
    document.getSelection()?.removeAllRanges();
    setChatOpen(true);
  }

  /** Follows a quote from the chat without moving the saved reading place. */
  function visitPassage(message: MessageDto) {
    const to = message.quote!;
    if (to.bookId !== bookId || to.page === null) return;
    flush();
    setBack((held) => held ?? page);
    setFind({ start: to.start, length: to.length });
    setPage(to.page);
    if (window.matchMedia('(max-width: 1023px)').matches) setChatOpen(false);
  }

  const total = document_?.numPages ?? 0;
  return (
    <ReaderFrame
      title={title}
      theme={settings.theme}
      group={group}
      chat={chatOpen}
      onChat={setChatOpen}
      chatExtras={{ quote, onQuoteDone: () => setQuote(null), position: String(back ?? page), onGoToPassage: visitPassage }}
      banner={
        back !== null ? (
          <ReturnBanner
            onBack={() => {
              unmark.current();
              setPage(back);
              setBack(null);
            }}
            onStay={() => setBack(null)}
          />
        ) : null
      }
      tools={
        <>
          {group ? (
            <>
              <button type="button" className="btn btn-quiet" aria-haspopup="dialog" disabled={drawn !== page} onPointerDown={(e) => e.preventDefault()} onClick={() => (picked && !picked.tooLong ? discuss(picked) : setSentences(sentencesOnScreen(layer.current!, box.current!)))}>Quote</button>
              <button type="button" className="btn btn-quiet" aria-pressed={marks.on} onClick={marks.toggle}><span>Marks<span className="sr-only"> on discussed passages</span>: {marks.on ? 'on' : 'off'}</span></button>
            </>
          ) : null}
          <button type="button" className="btn btn-quiet" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom(zoom - 0.25)}>−</button>
          <span className="text-sm">{Math.round(zoom * 100)}%</span>
          <button type="button" className="btn btn-quiet" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.25)}>+</button>
        </>
      }
      footer={
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="btn btn-quiet" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <label className="flex items-center gap-2 text-sm">
            Page
            <input
              type="number"
              className="input !w-20"
              min={1}
              max={total || 1}
              value={page}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (next >= 1 && next <= total) setPage(next);
              }}
            />
            <span className="whitespace-nowrap">of {total || '…'}</span>
          </label>
          <button type="button" className="btn btn-quiet" disabled={page >= total} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      }
    >
      <div
        ref={box}
        tabIndex={0}
        aria-label="Book pages"
        className="min-w-0 flex-1 overflow-auto p-3"
        onClick={(e) => marks.activate(e.target)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && marks.activate(e.target)) e.preventDefault();
        }}
      >
        {error ? <p className="notice notice-error text-ink" role="alert">{error}</p> : null}
        {!document_ && !error ? <p role="status">Opening the book…</p> : null}
        <div className="relative mx-auto w-fit">
          <canvas ref={canvas} className="block bg-white" role="img" aria-label={`Page ${page} of ${title}`} />
          <div ref={layer} className="textLayer" />
        </div>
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
