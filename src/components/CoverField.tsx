'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { pdfFirstPage } from '@/lib/pdf-cover';
import { MAX_COVER_BYTES } from '@/lib/upload';
import { Cover } from './Cover';

/** What to do with the cover when the book is saved: a new picture, the app's design, or neither. */
export type CoverChoice = { file: File | null; designed: boolean };
export const NO_COVER_CHANGE: CoverChoice = { file: null, designed: false };

export function CoverField({
  title,
  current,
  slug = null,
  choice,
  onChange,
  bookFile = null,
}: {
  title: string;
  current: string | null;
  slug?: string | null;
  choice: CoverChoice;
  onChange: (next: CoverChoice) => void;
  /** The book file being added, if any, for covers that can come from it. */
  bookFile?: File | null;
}) {
  const id = useId();
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [contain, setContain] = useState(false);
  const preview = useMemo(() => (choice.file ? URL.createObjectURL(choice.file) : null), [choice.file]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const designed = slug ? `/covers/${slug}.svg` : null;
  const isDesigned = !current || current === designed;
  const name = title.trim() || 'Your book';
  const kind = bookFile?.name.toLowerCase().split('.').pop();

  function take(file: File | undefined | null) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return setError('Use a JPG, PNG or WebP picture.');
    if (file.size > MAX_COVER_BYTES) return setError('Cover pictures can be at most 5 MB.');
    setError('');
    onChange({ file, designed: false });
  }

  return (
    <fieldset className="cover-field">
      <legend>Cover</legend>
      <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
        <div className="self-start" aria-live="polite">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={preview}
              alt="Preview of the new cover"
              className="cover"
              style={{ objectFit: contain ? 'contain' : 'cover' }}
              onLoad={(e) => {
                const shape = e.currentTarget.naturalWidth / e.currentTarget.naturalHeight / (2 / 3);
                setContain(shape <= 0.85 || shape >= 1.18);
              }}
            />
          ) : (
            <Cover book={{ title: name, coverImage: choice.designed ? designed : current }} />
          )}
        </div>
        <div
          className={`drop ${over ? 'drop-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            take(e.dataTransfer.files[0]);
          }}
        >
          <label htmlFor={id} className="label">Choose a cover picture</label>
          <input
            id={id}
            type="file"
            className="input"
            accept="image/jpeg,image/png,image/webp"
            aria-describedby={`${id}-hint`}
            onChange={(e) => {
              take(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <p id={`${id}-hint`} className="hint">JPG, PNG or WebP up to 5 MB. You can also drop a picture here.</p>
          <div className="flex flex-wrap gap-2">
            {kind === 'pdf' ? (
              <button
                type="button"
                className="btn btn-quiet"
                disabled={drawing}
                onClick={async () => {
                  setDrawing(true);
                  try {
                    take(await pdfFirstPage(bookFile!));
                  } catch {
                    setError('The first page could not be drawn. Choose a picture instead.');
                  } finally {
                    setDrawing(false);
                  }
                }}
              >
                {drawing ? 'Drawing…' : 'Use the PDF’s first page'}
              </button>
            ) : null}
            {choice.file || choice.designed ? (
              <button type="button" className="btn btn-quiet" onClick={() => onChange(NO_COVER_CHANGE)}>Undo cover change</button>
            ) : null}
            {!choice.designed && !isDesigned ? (
              <button type="button" className="btn btn-quiet" onClick={() => onChange({ file: null, designed: true })}>Use designed cover</button>
            ) : null}
          </div>
          {kind === 'epub' && !choice.file && !current ? <p className="hint">If the EPUB has its own cover, it will be used.</p> : null}
          {choice.file || choice.designed ? <p className="hint">Save to keep this change.</p> : null}
          {error ? <p className="notice notice-error" role="alert">{error}</p> : null}
        </div>
      </div>
    </fieldset>
  );
}
