'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Field, Message } from '@/components/Form';
import { api } from '@/lib/api';
import { sendCover, sendFile } from '@/lib/upload';
import { CoverField, NO_COVER_CHANGE, type CoverChoice } from '@/components/CoverField';

export function UploadForm({ clubId, genres }: { clubId: string; genres: { id: string; name: string }[] }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy?: string; error?: string; success?: string }>({});
  const [cover, setCover] = useState<CoverChoice>(NO_COVER_CHANGE);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file') as File;
    if (!file?.size) return setState({ error: 'Choose a file.' });
    if (file.size > 15 * 1024 * 1024) return setState({ error: 'Files can be at most 15 MB.' });
    if (!data.get('rights')) return setState({ error: 'Confirm that you have the right to share this file.' });
    setState({ busy: 'Uploading the file…' });
    try {
      const uploadId = await sendFile(`/api/clubs/${clubId}/uploads`, file);
      setState({ busy: 'Checking the file…' });
      const { title, author, genreId, description } = Object.fromEntries(data) as Record<string, string>;
      const { bookId } = await api<{ bookId: string }>(`/api/clubs/${clubId}/uploads/${uploadId}/finish`, { method: 'POST', body: { title, author, genreId, description } });
      let note = 'Book added to your club.';
      if (cover.file) {
        setState({ busy: 'Saving the cover…' });
        const url = `/api/clubs/${clubId}/books/${bookId}/cover`;
        // The book is already saved, so a refused picture is reported without undoing it.
        await sendCover(`${url}/upload`, url, cover.file).catch((failure: Error) => {
          note = `Book added, but not its cover. ${failure.message} You can add one with Edit.`;
        });
      }
      form.reset();
      setCover(NO_COVER_CHANGE);
      setFile(null);
      setTitle('');
      setState({ success: note });
      router.refresh();
    } catch (failure) {
      setState({ error: (failure as Error).message });
    }
  }

  return (
    <form method="post" onSubmit={submit} className="flex flex-col gap-4">
      <Field label="Title" name="title" required maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      <Field label="Author" name="author" required maxLength={200} />
      <div className="field">
        <label htmlFor="genreId">Genre</label>
        <select id="genreId" name="genreId" className="input">
          {genres.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="description">Description</label>
        <textarea id="description" name="description" className="input" rows={3} required maxLength={3000} />
      </div>
      <div className="field">
        <label htmlFor="file">Book file (EPUB, PDF or TXT, up to 15 MB)</label>
        <input id="file" name="file" type="file" className="input" accept=".epub,.pdf,.txt" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <CoverField title={title} current={null} choice={cover} onChange={setCover} bookFile={file} />
      <label className="check">
        <input type="checkbox" name="rights" />
        I confirm that I have the right to share this book and its cover with my club
      </label>
      <Message error={state.error} success={state.success ?? state.busy} />
      <button className="btn self-start" disabled={!!state.busy}>Add book</button>
    </form>
  );
}
