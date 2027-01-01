import { bindingFor } from '@/lib/spine';

/** Covers are local SVGs, uploaded images or admin-supplied URLs; books without one get a cloth binding. */
export function Cover({ book, className = '' }: { book: { title: string; coverImage: string | null }; className?: string }) {
  if (!book.coverImage) {
    return (
      <div role="img" aria-label={`Cover of ${book.title}`} className={`cover made-cover ${className}`} style={{ background: bindingFor(book.title).colour }}>
        <strong aria-hidden="true">{book.title}</strong>
        <span aria-hidden="true" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={book.coverImage} alt={`Cover of ${book.title}`} width={320} height={480} loading="lazy" className={`cover ${className}`} />
  );
}
