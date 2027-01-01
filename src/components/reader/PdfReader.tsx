'use client';

import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useReaderSettings, useSaveProgress } from './useReaderSettings';
import { ReaderFrame } from './ReaderFrame';

type Props = { bookId: string; title: string; initialPosition: string | null; group: { id: string; isAdmin: boolean } | null };

export default function PdfReader({ bookId, title, initialPosition, group }: Props) {
  const settings = useReaderSettings();
  const { save, flush } = useSaveProgress(bookId);
  const [document_, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(() => Math.max(1, Number(initialPosition?.split(':')[0]) || 1));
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
    })().catch((failure: Error) => {
      if (failure.name !== 'RenderingCancelledException') setError('This page could not be shown.');
    });
    save(String(page), (page / document_.numPages) * 100);
    return () => {
      stopped = true;
      cancel();
    };
  }, [document_, page, width, zoom, save]);

  const total = document_?.numPages ?? 0;
  return (
    <ReaderFrame
      title={title}
      theme={settings.theme}
      group={group}
      tools={
        <>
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
      <div ref={box} tabIndex={0} aria-label="Book pages" className="min-w-0 flex-1 overflow-auto p-3">
        {error ? <p className="notice notice-error text-ink" role="alert">{error}</p> : null}
        {!document_ && !error ? <p role="status">Opening the book…</p> : null}
        <canvas ref={canvas} className="mx-auto block bg-white" role="img" aria-label={`Page ${page} of ${title}`} />
      </div>
    </ReaderFrame>
  );
}
