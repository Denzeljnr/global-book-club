'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CoverField, NO_COVER_CHANGE, type CoverChoice } from '@/components/CoverField';
import { Field, Message } from '@/components/Form';
import { api } from '@/lib/api';
import { sendCover } from '@/lib/upload';

type Book = { id: string; title: string; author: string; genreId: string; description: string; coverImage: string | null };

export function EditBookForm({ clubId, book, genres }: { clubId: string; book: Book; genres: { id: string; name: string }[] }) {
  const router = useRouter();
  const [values, setValues] = useState(book);
  const [cover, setCover] = useState<CoverChoice>(NO_COVER_CHANGE);
  // A saved cover stays previewed until the server's new one arrives; then the choice is done with.
  const [shown, setShown] = useState(book.coverImage);
  if (shown !== book.coverImage) {
    setShown(book.coverImage);
    setCover(NO_COVER_CHANGE);
  }
  const [confirmed, setConfirmed] = useState(false);
  const [state, setState] = useState<{ busy?: string; error?: string; success?: string }>({});
  const text = (name: 'title' | 'author' | 'description') => ({
    name,
    value: values[name],
    onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [name]: e.target.value })),
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (cover.file && !confirmed) return setState({ error: 'Confirm that you have the right to share this cover.' });
    setState({ busy: 'Saving…' });
    const url = `/api/clubs/${clubId}/books/${book.id}`;
    try {
      const { title, author, genreId, description } = values;
      await api(url, { method: 'PATCH', body: { title, author, genreId, description } });
      if (cover.file) await sendCover(`${url}/cover/upload`, `${url}/cover`, cover.file);
      else if (cover.designed) await api(`${url}/cover`, { method: 'DELETE' });
      setState({ success: 'Book saved.' });
      router.refresh();
    } catch (failure) {
      setState({ error: (failure as Error).message });
    }
  }

  return (
    <form method="post" onSubmit={submit} className="flex max-w-xl flex-col gap-4">
      <CoverField title={values.title} current={book.coverImage} choice={cover} onChange={setCover} />
      <Field label="Title" {...text('title')} required maxLength={200} />
      <Field label="Author" {...text('author')} required maxLength={200} />
      <div className="field">
        <label htmlFor="genre">Genre</label>
        <select id="genre" className="input" value={values.genreId} onChange={(e) => setValues((v) => ({ ...v, genreId: e.target.value }))}>
          {genres.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="description">Description</label>
        <textarea id="description" className="input" rows={3} required maxLength={3000} {...text('description')} />
      </div>
      {cover.file ? (
        <label className="check">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          I confirm that I have the right to share this book and its cover with my club
        </label>
      ) : null}
      <Message error={state.error} success={state.success ?? state.busy} />
      <button className="btn self-start" disabled={!!state.busy}>Save book</button>
    </form>
  );
}
