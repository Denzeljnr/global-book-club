'use client';

import Link from 'next/link';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className="wrap narrow py-16">
      <h1>Something went wrong</h1>
      <p className="my-4">The page could not be loaded. Your reading and messages are safe.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn" onClick={reset}>Try again</button>
        <Link href="/" className="btn btn-quiet">Go to the front page</Link>
      </div>
    </main>
  );
}
