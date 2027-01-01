import Link from 'next/link';
import { PAGE_SIZE, type Params } from '@/lib/list';

/** The total, and the way to the other pages. */
export function Pager({ total, page, params, prefix = '', noun = 'result' }: { total: number; page: number; params: Params; prefix?: string; noun?: string }) {
  const plural = noun.endsWith('y') ? `${noun.slice(0, -1)}ies` : `${noun}s`;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (to: number) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (typeof value === 'string') query.set(key, value);
    query.set(`${prefix}page`, String(to));
    return `?${query}`;
  };
  return (
    <div className="my-3 flex flex-wrap items-center gap-x-4 gap-y-1">
      <p className="hint" role="status">
        {total} {total === 1 ? noun : plural}{pages > 1 ? `, page ${page} of ${pages}` : ''}
      </p>
      {pages > 1 ? (
        <nav aria-label={`Pages of ${plural}`} className="flex gap-2">
          {page > 1 ? <Link href={href(page - 1)} className="btn btn-quiet" scroll={false}>Previous</Link> : null}
          {page < pages ? <Link href={href(page + 1)} className="btn btn-quiet" scroll={false}>Next</Link> : null}
        </nav>
      ) : null}
    </div>
  );
}
