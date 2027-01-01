import Link from 'next/link';
import { Page } from '@/components/Page';
import { currentUser } from '@/lib/server-user';

const SHELF = [
  ['frankenstein', 'Frankenstein'],
  ['persuasion', 'Persuasion'],
  ['the-moonstone', 'The Moonstone'],
  ['walden', 'Walden'],
  ['the-time-machine', 'The Time Machine'],
  ['leaves-of-grass', 'Leaves of Grass'],
] as const;

export default async function Home() {
  const user = await currentUser();
  return (
    <Page>
      <section className="grid gap-8 py-4 lg:grid-cols-[5fr_6fr] lg:items-end lg:py-10">
        <div>
          <h1>One book a month, read in good company</h1>
          <p className="my-4 max-w-[48ch] text-lg">
            Tell us which genres you like. Each month you get a book and a small group of people reading the same one.
            Read it here or download it, and talk it over as you go.
          </p>
          <div className="flex flex-wrap gap-3">
            {user ? (
              <Link href="/dashboard" className="btn">Go to your dashboard</Link>
            ) : (
              <>
                <Link href="/signup" className="btn">Join the book club</Link>
                <Link href="/login" className="btn btn-quiet">I already have an account</Link>
              </>
            )}
          </div>
        </div>
        <div className="shelf grid grid-cols-3 items-end gap-2 sm:grid-cols-6" aria-label="Some books from the library">
          {SHELF.map(([slug, title], i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={slug}
              src={`/covers/${slug}.svg`}
              alt={title}
              width={320}
              height={480}
              className={`cover ${i > 2 ? 'hidden sm:block' : ''}`}
            />
          ))}
        </div>
      </section>
      <section className="section mt-6">
        <h2>How a month goes</h2>
        <ol className="mt-4 grid gap-6 md:grid-cols-3">
          <li>
            <h3>You get a book</h3>
            <p>It comes from one of your genres, and it is one this club has not given you before.</p>
          </li>
          <li>
            <h3>You read and talk</h3>
            <p>Your group has a private live chat. Mark spoilers so slower readers can choose when to look.</p>
          </li>
          <li>
            <h3>The month closes</h3>
            <p>The chat is kept for you to reread, the book joins your history, you rate it, and the next one arrives.</p>
          </li>
        </ol>
      </section>
    </Page>
  );
}
