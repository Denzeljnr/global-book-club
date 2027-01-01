import { suggestGenre } from '@/lib/import/genre';
import type { Draft, Step } from '@/lib/import/save';
import { MAX_FILE_BYTES } from '@/server/books/limits';

export type Genre = { id: string; name: string; slug: string };

export type Row = Draft & {
  file: File | null;
  source: string;
  subjects: string[];
  sure: boolean;
  /** Once the admin has chosen, no suggestion replaces it. */
  genreChosen: boolean;
  note: string;
  year?: number;
  selected: boolean;
  skip: boolean;
  status: 'ready' | 'busy' | 'saved' | 'failed';
  step?: Step;
  problem?: string;
};

export const tooLarge = (row: Row) => (row.file?.size ?? 0) > MAX_FILE_BYTES;

export function suggestion(title: string, subjects: string[], genres: Genre[]) {
  const { slug, sure } = suggestGenre(title, subjects);
  return { genreId: (genres.find((g) => g.slug === slug) ?? genres[0]!).id, sure };
}

export function newRow(found: { title: string; author: string; subjects?: string[]; file?: File; note?: string }, genres: Genre[]): Row {
  const subjects = found.subjects ?? [];
  return {
    id: crypto.randomUUID(),
    title: found.title,
    author: found.author,
    ...suggestion(found.title, subjects, genres),
    externalUrl: '',
    rightsBasis: 'no_file',
    file: found.file ?? null,
    source: found.file?.name ?? 'Pasted list',
    subjects,
    genreChosen: false,
    note: found.note ?? '',
    selected: false,
    skip: false,
    status: 'ready',
  };
}
