'use client';

import { memo } from 'react';
import { Field } from '@/components/Form';
import { tooLarge, type Genre, type Row } from './rows';

const RIGHTS = [
  ['no_file', 'Details only (no file)'],
  ['public_domain', 'Upload: public domain'],
  ['licensed', 'Upload: licensed to me'],
  ['own_work', 'Upload: my own work'],
] as const;

function progressText(row: Row) {
  if (row.status === 'saved') return row.file && row.rightsBasis !== 'no_file' ? 'Saved as a draft, with its file.' : 'Saved as a draft.';
  if (row.status !== 'busy' || !row.step) return '';
  if (row.step.step === 'uploading') return `Uploading: ${row.step.percent}%`;
  if (row.step.step === 'checking') return 'Checking the file…';
  if (row.step.step === 'waiting') return 'Waiting for the connection. It will carry on by itself.';
  return 'Saving…';
}

export const ImportRow = memo(function ImportRow({
  row,
  genres,
  duplicate,
  locked,
  change,
  lookUp,
}: {
  row: Row;
  genres: Genre[];
  duplicate: string;
  locked: boolean;
  change: (id: string, patch: Partial<Row>) => void;
  lookUp: (id: string) => void;
}) {
  const done = row.status === 'saved' || row.status === 'busy';
  const disabled = done || locked;
  const set = (patch: Partial<Row>) => change(row.id, patch);
  return (
    <li aria-label={row.title || row.source} className={`sheet min-w-0 ${row.skip ? 'opacity-70' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <label className="check">
          <input type="checkbox" checked={row.selected} disabled={disabled} onChange={(e) => set({ selected: e.target.checked })} />
          Select
        </label>
        <label className="check">
          <input type="checkbox" checked={row.skip} disabled={disabled} onChange={(e) => set({ skip: e.target.checked })} />
          Skip
        </label>
      </div>
      <p className="hint [overflow-wrap:anywhere]">
        {row.source}
        {row.note ? `. ${row.note}` : ''}
      </p>
      {duplicate ? <p className="notice notice-error my-2">Likely duplicate of {duplicate}</p> : null}

      <div className="mt-2 grid gap-3 md:grid-cols-2">
        <Field label="Title" name="title" value={row.title} disabled={disabled} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
        <Field
          label="Author"
          name="author"
          value={row.author}
          disabled={disabled}
          maxLength={200}
          hint={row.author.trim() ? undefined : 'Needed before this book can be saved.'}
          onChange={(e) => set({ author: e.target.value })}
        />
        <div className="field">
          <label htmlFor={`genre-${row.id}`}>Genre</label>
          <select
            id={`genre-${row.id}`}
            className="input"
            value={row.genreId}
            disabled={disabled}
            onChange={(e) => set({ genreId: e.target.value, genreChosen: true, sure: true })}
          >
            {genres.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
          {row.sure ? null : <strong className="text-rust">Uncertain guess: please check</strong>}
        </div>
        <div className="field">
          <label htmlFor={`rights-${row.id}`}>File and rights</label>
          <select
            id={`rights-${row.id}`}
            className="input"
            value={row.rightsBasis}
            disabled={disabled || !row.file || tooLarge(row)}
            onChange={(e) => set({ rightsBasis: e.target.value as Row['rightsBasis'] })}
          >
            {RIGHTS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <span className="hint">
            {!row.file ? 'No file was chosen for this book.' : tooLarge(row) ? 'Over 15 MB, so the file cannot be uploaded.' : ''}
            {row.year ? ` Open Library says first published ${row.year}. That is only a hint, not proof that you may share this file.` : ''}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-x-4">
        <details className="min-w-0 grow">
          <summary className="linkish">Link for getting a copy{row.externalUrl ? ' (added)' : ''}</summary>
          <Field label="Link (https, optional)" name="externalUrl" type="url" value={row.externalUrl} disabled={disabled} maxLength={500} onChange={(e) => set({ externalUrl: e.target.value.trim() })} />
        </details>
        {disabled ? null : (
          <button type="button" className="linkish" onClick={() => lookUp(row.id)}>Look up again</button>
        )}
      </div>

      {row.status === 'busy' && row.step?.step === 'uploading' ? (
        <progress className="progress my-2" max={100} value={row.step.percent} aria-label={`Uploading ${row.title}`} />
      ) : null}
      <p aria-live="polite" className="font-semibold">{progressText(row)}</p>
      {row.status === 'failed' ? <p className="notice notice-error" role="alert">{row.problem}</p> : null}
    </li>
  );
});
