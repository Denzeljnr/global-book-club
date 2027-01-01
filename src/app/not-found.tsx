import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main id="main" className="wrap narrow py-16">
      <h1>That page is not on our shelves</h1>
      <p className="my-4">The address may be mistyped, or the page may belong to a group you are not part of.</p>
      <Link href="/" className="btn">Go to the front page</Link>
    </main>
  );
}
