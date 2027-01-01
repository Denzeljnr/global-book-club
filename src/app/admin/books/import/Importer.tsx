'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Message } from '@/components/Form';
import { api, ApiError } from '@/lib/api';
import { isDuplicate, type Named } from '@/lib/import/duplicates';
import { readFileDetails } from '@/lib/import/read-file';
import { saveBook, type Tools } from '@/lib/import/save';
import { fromList } from '@/lib/import/text';
import { plural } from '@/lib/plural';
import { sendFile } from '@/lib/upload';
import { MAX_FILE_BYTES } from '@/server/books/limits';
import { ImportRow } from './ImportRow';
import { newRow, suggestion, type Genre, type Row } from './rows';

const MAX_ROWS = 300;
/** Open Library asks for no more than about one request a second. */
const LOOKUP_GAP_MS = 1000;

type Lookup = { available: boolean; author?: string; year?: number; subjects: string[] };

const signal = () => AbortSignal.timeout(90_000);
/** Remembers each answer, so that typing in one row does not search the whole library again. */
function libraryMatcher(library: Named[]) {
  const answers = new Map<string, Named | null>();
  return (row: Named): Named | null => {
    const key = JSON.stringify([row.title, row.author]);
    let match = answers.get(key);
    if (match === undefined) answers.set(key, (match = library.find((book) => isDuplicate(row, book)) ?? null));
    return match;
  };
}

const ready = (row: Row) => row.status !== 'saved' && !row.skip && !!row.title.trim() && !!row.author.trim();

export function Importer({ genres, library }: { genres: Genre[]; library: Named[] }) {
  const router = useRouter();
  const [rows, setRowState] = useState<Row[]>([]);
  // The loops below outlive any one render, so they read the rows from here.
  const latest = useRef<Row[]>([]);
  const setRows = useCallback((update: (rows: Row[]) => Row[]) => {
    latest.current = update(latest.current);
    setRowState(latest.current);
  }, []);
  const change = useCallback((id: string, patch: Partial<Row>) => setRows((all) => all.map((r) => (r.id === id ? { ...r, ...patch } : r))), [setRows]);

  const [list, setList] = useState('');
  const [reading, setReading] = useState('');
  const [looking, setLooking] = useState(0);
  const [lookupNote, setLookupNote] = useState('');
  const [saving, setSaving] = useState('');
  const [notice, setNotice] = useState<{ error?: string; success?: string }>({});
  const [bulkGenre, setBulkGenre] = useState(genres[0]!.id);

  // --- Open Library, one book at a time, without holding anything else up. ---
  const queue = useRef<string[]>([]);
  const working = useRef(false);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const work = useCallback(async () => {
    if (working.current) return;
    working.current = true;
    let failures = 0;
    while (queue.current.length && !closed.current) {
      setLooking(queue.current.length);
      const id = queue.current.shift()!;
      const row = latest.current.find((r) => r.id === id);
      if (!row || row.status === 'saved' || !row.title.trim()) continue;
      const result = await api<Lookup>('/api/admin/books/lookup', { method: 'POST', body: { title: row.title, author: row.author }, signal: signal() }).catch(
        (): Lookup => ({ available: false, subjects: [] }),
      );
      // The row may have been edited or saved in the meantime.
      const now = latest.current.find((r) => r.id === id);
      if (!now || now.status === 'saved' || now.status === 'busy') continue;
      if (result.available) {
        failures = 0;
        setLookupNote('');
        const subjects = [...new Set([...now.subjects, ...result.subjects])];
        const author = !now.author.trim() && result.author ? result.author : now.author;
        change(id, {
          subjects,
          author,
          year: result.year,
          note: author === now.author ? now.note : 'Author from Open Library: please check',
          ...(now.genreChosen ? {} : suggestion(now.title, subjects, genres)),
        });
      } else if (++failures >= 3) {
        queue.current = [];
        setLookupNote('Open Library is not answering. You can fill in anything missing yourself and carry on.');
      }
      if (queue.current.length) await new Promise((done) => setTimeout(done, LOOKUP_GAP_MS));
    }
    working.current = false;
    setLooking(0);
  }, [change, genres]);

  const enqueue = useCallback(
    (ids: string[]) => {
      queue.current.push(...ids);
      void work();
    },
    [work],
  );
  const lookUp = useCallback((id: string) => enqueue([id]), [enqueue]);

  function add(added: Row[]) {
    setRows((all) => [...all, ...added]);
    enqueue(added.map((r) => r.id));
  }

  async function chooseFiles(input: HTMLInputElement) {
    const files = [...(input.files ?? [])];
    input.value = '';
    const usable = files.filter((f) => /\.(epub|pdf|txt)$/i.test(f.name) && f.size > 0).slice(0, MAX_ROWS - latest.current.length);
    setNotice(usable.length < files.length ? { error: `${files.length - usable.length} left out: only EPUB, PDF and TXT files, up to ${MAX_ROWS} books at a time.` } : {});
    for (const [index, file] of usable.entries()) {
      setReading(`Reading file ${index + 1} of ${usable.length}…`);
      const details = await readFileDetails(file, MAX_FILE_BYTES);
      add([newRow({ ...details, file, note: details.fromName ? 'Title taken from the file name' : '' }, genres)]);
    }
    setReading('');
  }

  function addList() {
    const found = fromList(list).slice(0, MAX_ROWS - latest.current.length);
    if (!found.length) return setNotice({ error: 'Write one title on each line first.' });
    setNotice({});
    setList('');
    add(found.map((guess) => newRow(guess, genres)));
  }

  // --- Duplicates: against the library, and against books higher up this list. ---
  const inLibrary = useMemo(() => libraryMatcher(library), [library]);
  const duplicates = useMemo(() => {
    const found = new Map<string, string>();
    rows.forEach((row, index) => {
      if (!row.title.trim() || row.status === 'saved') return;
      const match = inLibrary(row);
      const above = match ? undefined : rows.slice(0, index).find((other) => isDuplicate(row, other));
      const text = match ? `“${match.title}” by ${match.author}, already in the library.` : above ? `“${above.title}” higher up this list.` : '';
      if (text) found.set(row.id, text);
    });
    return found;
  }, [rows, inLibrary]);

  // --- Saving, one book at a time. One failure never stops the rest. ---
  const stop = useRef(false);
  const wake = useRef<() => void>(() => {});

  async function save() {
    const ids = latest.current.filter(ready).map((r) => r.id);
    if (!ids.length) return;
    stop.current = false;
    setNotice({});
    const tools: Tools = {
      create: (draft) => api('/api/admin/books/import', { method: 'POST', body: draft, signal: signal() }),
      send: (file, progress) => sendFile('/api/admin/uploads', file, progress),
      finish: (uploadId, bookId) => api(`/api/admin/uploads/${uploadId}/finish`, { method: 'POST', body: { bookId }, signal: signal() }),
      stopped: () => stop.current,
      pause: (seconds) =>
        new Promise((resolve) => {
          const done = () => {
            clearTimeout(timer);
            window.removeEventListener('online', done);
            resolve();
          };
          // With no connection at all there is nothing to do until it returns.
          const timer = navigator.onLine ? setTimeout(done, seconds * 1000) : undefined;
          window.addEventListener('online', done);
          wake.current = done;
        }),
    };
    let saved = 0;
    let failed = 0;
    for (const [index, id] of ids.entries()) {
      const row = latest.current.find((r) => r.id === id);
      if (stop.current) break;
      if (!row || !ready(row)) continue;
      setSaving(`Saving book ${index + 1} of ${ids.length}…`);
      change(id, { status: 'busy', step: { step: 'saving' }, problem: undefined, selected: false });
      const { title, author, genreId, externalUrl, rightsBasis, file } = row;
      try {
        await saveBook({ id, title, author, genreId, externalUrl, rightsBasis }, file, tools, (step) => change(id, { step }));
        change(id, { status: 'saved', step: undefined });
        saved++;
      } catch (error) {
        failed++;
        change(id, { status: 'failed', step: undefined, problem: (error as Error).message });
        // Logged out: every other book would fail the same way.
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) break;
      }
    }
    setSaving('');
    setNotice({
      success: saved ? `${plural(saved, 'book')} saved as drafts.` : undefined,
      error: failed ? `${plural(failed, 'book')} could not be finished. The reason is shown on each; press Save to try again.` : undefined,
    });
    router.refresh();
  }

  const unsaved = rows.some((r) => r.status !== 'saved' && !r.skip);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  const open = rows.filter((r) => r.status !== 'saved');
  const selected = open.filter((r) => r.selected);
  const count = rows.filter(ready).length;
  const needAuthor = open.filter((r) => !r.skip && !r.author.trim()).length;
  const bulk = (patch: Partial<Row>) => setRows((all) => all.map((r) => (r.selected && r.status !== 'saved' ? { ...r, ...patch } : r)));
  const busy = !!saving;

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="sheet field">
          <label htmlFor="import-files">Book files (EPUB, PDF or TXT)</label>
          <input id="import-files" type="file" multiple className="input" accept=".epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain" disabled={busy || !!reading} onChange={(e) => chooseFiles(e.target)} />
          <span className="hint">Choose many at once. Nothing is uploaded until you say so.</span>
        </div>
        <div className="sheet field">
          <label htmlFor="import-list">Or paste titles, one on each line</label>
          <textarea id="import-list" className="input" rows={4} value={list} onChange={(e) => setList(e.target.value)} placeholder={'Dracula - Bram Stoker\nEmma by Jane Austen'} />
          <span className="hint">The author is optional.</span>
          <button type="button" className="btn btn-quiet self-start" onClick={addList} disabled={busy}>Add these titles</button>
        </div>
      </div>

      <div aria-live="polite" className="hint">
        {reading}
        {looking ? <p>Looking up {plural(looking, 'book')} on Open Library. Only titles and authors are sent. You can carry on meanwhile.</p> : null}
        {lookupNote}
      </div>

      {rows.length ? (
        <>
          <fieldset className="cover-field" disabled={busy}>
            <legend>Change several at once</legend>
            <div className="flex flex-wrap items-end gap-3">
              <label className="check">
                <input
                  type="checkbox"
                  checked={open.length > 0 && selected.length === open.length}
                  onChange={(e) => setRows((all) => all.map((r) => (r.status === 'saved' ? r : { ...r, selected: e.target.checked })))}
                />
                Select every book
              </label>
              <div className="field">
                <label htmlFor="bulk-genre">Genre for selected books</label>
                <select id="bulk-genre" className="input" value={bulkGenre} onChange={(e) => setBulkGenre(e.target.value)}>
                  {genres.map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              </div>
              <button type="button" className="btn btn-quiet" disabled={!selected.length} onClick={() => bulk({ genreId: bulkGenre, genreChosen: true, sure: true })}>Set genre</button>
              <button type="button" className="btn btn-quiet" disabled={!selected.length} onClick={() => bulk({ skip: true })}>Skip selected</button>
              <button type="button" className="btn btn-quiet" disabled={!selected.length} onClick={() => bulk({ skip: false })}>Include selected</button>
              {duplicates.size ? (
                <button type="button" className="btn btn-quiet" onClick={() => setRows((all) => all.map((r) => (duplicates.has(r.id) ? { ...r, skip: true } : r)))}>
                  Skip likely duplicates ({duplicates.size})
                </button>
              ) : null}
            </div>
            <p className="hint mt-2">{plural(selected.length, 'book')} selected. Rights are always chosen one book at a time.</p>
          </fieldset>

          <ul className="flex flex-col gap-3" aria-label="Books to import">
            {rows.map((row) => (
              <ImportRow key={row.id} row={row} genres={genres} duplicate={duplicates.get(row.id) ?? ''} locked={busy} change={change} lookUp={lookUp} />
            ))}
          </ul>

          <div className="flex flex-col gap-3">
            <p className="hint">
              Choosing to upload a file confirms that you have the right to share that book.
              {needAuthor ? ` ${plural(needAuthor, 'book')} still ${needAuthor === 1 ? 'needs' : 'need'} an author.` : ''}
              {busy ? ' Keep this page open until it has finished.' : ''}
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="btn" onClick={save} disabled={busy || !!reading || !count}>
                Save {plural(count, 'book')} as drafts
              </button>
              {busy ? (
                <button
                  type="button"
                  className="btn btn-quiet"
                  onClick={() => {
                    stop.current = true;
                    wake.current();
                  }}
                >
                  Stop
                </button>
              ) : null}
              <Link href="/admin/books/drafts" className="btn btn-quiet">Check and activate drafts</Link>
            </div>
            <p aria-live="polite" className="font-semibold">{saving}</p>
          </div>
        </>
      ) : null}
      <Message error={notice.error} success={notice.success} />
    </div>
  );
}
