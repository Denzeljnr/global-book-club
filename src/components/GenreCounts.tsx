import { LOW_GENRE_THRESHOLD } from '@/server/services/admin';

/** How many books each genre can give out now, so that gaps are easy to see. */
export function GenreCounts({ genres }: { genres: { id: string; name: string; books: number }[] }) {
  return (
    <section aria-labelledby="genre-counts" className="mb-6">
      <h2 id="genre-counts" className="!text-lg">Active books by genre</h2>
      <ul className="mt-2 grid grid-cols-2 gap-x-6 md:grid-cols-4">
        {genres.map((genre) => (
          <li key={genre.id} className="border-b border-rule py-1">
            <span className="flex justify-between gap-2">
              <span>{genre.name}</span>
              <strong>{genre.books}</strong>
            </span>
            {genre.books < LOW_GENRE_THRESHOLD ? <span className="block text-sm font-semibold text-rust">Running low</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
