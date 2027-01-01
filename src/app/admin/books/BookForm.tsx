'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Field, Message } from '@/components/Form';
import { CoverField, NO_COVER_CHANGE, type CoverChoice } from '@/components/CoverField';
import { api } from '@/lib/api';
import { sendCover } from '@/lib/upload';

export type BookValues = {
  id?: string;
  title: string;
  author: string;
  genreId: string;
  description: string;
  coverUrl: string;
  coverImage: string | null;
  slug: string | null;
  externalUrl: string;
  readInApp: boolean;
  allowDownload: boolean;
  rightsBasis: string;
  rightsNote: string;
};

const RIGHTS = [
  ['no_file', 'No file (members get their own copy)'],
  ['public_domain', 'Public domain'],
  ['licensed', 'Licensed to me'],
  ['own_work', 'My own work'],
] as const;

async function upload(bookId: string, file: File, progress: (text: string) => void) {
  const target = await api<{ uploadId: string; url: string; headers: Record<string, string> }>('/api/admin/uploads', {
    method: 'POST',
    body: { filename: file.name, size: file.size, rightsConfirmed: true },
  });
  progress('Uploading the file…');
  // Straight to storage: this request does not pass through the site's size limit.
  const sent = await fetch(target.url, { method: 'PUT', headers: target.headers, body: file }).catch(() => null);
  if (!sent?.ok) throw new Error('The file did not upload. Check your connection and try again.');
  progress('Checking the file…');
  await api(`/api/admin/uploads/${target.uploadId}/finish`, { method: 'POST', body: { bookId } });
}

export function BookForm({ genres, initial }: { genres: { id: string; name: string }[]; initial: BookValues }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [confirmed, setConfirmed] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [cover, setCover] = useState<CoverChoice>(NO_COVER_CHANGE);
  // A saved cover stays previewed until the server's new one arrives; then the choice is done with.
  const [shown, setShown] = useState(initial.coverImage);
  if (shown !== initial.coverImage) {
    setShown(initial.coverImage);
    setCover(NO_COVER_CHANGE);
  }
  const [state, setState] = useState<{ busy?: string; error?: string; success?: string }>({});
  const set = (patch: Partial<BookValues>) => setValues((v) => ({ ...v, ...patch }));
  const text = (name: 'title' | 'author' | 'coverUrl' | 'externalUrl' | 'rightsNote') => ({
    name,
    value: values[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set({ [name]: e.target.value }),
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (file && values.rightsBasis === 'no_file') return setState({ error: 'Choose a rights basis before adding a file.' });
    if (file && !confirmed) return setState({ error: 'Confirm that you have the right to share this file.' });
    if (file && file.size > 15 * 1024 * 1024) return setState({ error: 'Files can be at most 15 MB.' });
    if (cover.file && !confirmed) return setState({ error: 'Confirm that you have the right to share this cover.' });
    setState({ busy: 'Saving…' });
    const { id, coverImage, slug, ...fields } = values;
    void coverImage;
    void slug;
    let bookId = id;
    try {
      const body = { ...fields, rightsConfirmed: confirmed };
      if (bookId) await api(`/api/admin/books/${bookId}`, { method: 'PUT', body });
      else bookId = (await api<{ id: string }>('/api/admin/books', { method: 'POST', body })).id;
      if (file) await upload(bookId!, file, (busy) => setState({ busy }));
      // After the file, so that a chosen cover wins over one found inside an EPUB.
      if (cover.file) {
        setState({ busy: 'Saving the cover…' });
        await sendCover('/api/admin/uploads', `/api/admin/books/${bookId}/cover`, cover.file);
      } else if (cover.designed && id) await api(`/api/admin/books/${bookId}/cover`, { method: 'DELETE' });
      setState({ success: 'Book saved.' });
      if (!id) router.push(`/admin/books/${bookId}`);
      router.refresh();
    } catch (failure) {
      setState({ error: (failure as Error).message });
      // The details were saved even if the file was refused, so continue on the edit page.
      if (!id && bookId) set({ id: bookId });
    }
  }

  return (
    <form method="post" onSubmit={submit} className="flex max-w-xl flex-col gap-4">
      <CoverField
        title={values.title}
        current={initial.coverImage}
        slug={values.slug}
        choice={cover}
        onChange={setCover}
        bookFile={file}
      />
      <Field label="Or a cover address (https)" type="url" {...text('coverUrl')} />
      <Field label="Title" {...text('title')} required />
      <Field label="Author" {...text('author')} required />
      <div className="field">
        <label htmlFor="genre">Genre</label>
        <select id="genre" className="input" value={values.genreId} onChange={(e) => set({ genreId: e.target.value })}>
          {genres.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="description">Description (optional)</label>
        <textarea id="description" className="input" rows={4} maxLength={3000} value={values.description} onChange={(e) => set({ description: e.target.value })} />
      </div>
      <Field label="Where to get a copy (https, optional)" type="url" {...text('externalUrl')} />
      <div className="field">
        <label htmlFor="rights">Rights basis</label>
        <select id="rights" className="input" value={values.rightsBasis} onChange={(e) => set({ rightsBasis: e.target.value })}>
          {RIGHTS.map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
      <Field label="Rights note (optional)" {...text('rightsNote')} />
      <div className="field">
        <label htmlFor="file">Book file (EPUB, PDF or TXT, up to 15 MB)</label>
        <input id="file" type="file" className="input" accept=".epub,.pdf,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      {values.rightsBasis !== 'no_file' || cover.file ? (
        <label className="check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          I confirm that I have the right to share this book and its cover with members
        </label>
      ) : null}
      <label className="check">
        <input type="checkbox" checked={values.readInApp} onChange={(e) => set({ readInApp: e.target.checked })} />
        Members can read it in the app
      </label>
      <label className="check">
        <input type="checkbox" checked={values.allowDownload} onChange={(e) => set({ allowDownload: e.target.checked })} />
        Members can download it
      </label>
      <Message error={state.error} success={state.success ?? state.busy} />
      <button className="btn self-start" disabled={!!state.busy}>Save book</button>
    </form>
  );
}
