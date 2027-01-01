/** Covers are local SVGs, uploaded images or admin-supplied URLs, so a plain img is used. */
export function Cover({ book, className = '' }: { book: { title: string; coverImage: string | null }; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={book.coverImage ?? '/covers/blank.svg'}
      alt={`Cover of ${book.title}`}
      width={320}
      height={480}
      loading="lazy"
      className={`cover ${className}`}
    />
  );
}
