import Link from 'next/link';
import { Ornament } from '@/components/Ornament';
import { Page } from '@/components/Page';
import { spineStyle } from '@/lib/spine';
import { currentUser } from '@/lib/server-user';
import starters from '../../seed/books.json';

/** Books from the starter library; some face out, the rest show their spines. */
const FACING = ['frankenstein', 'persuasion', 'the-moonstone'];

export default async function Home() {
  const user = await currentUser();
  const facing = FACING.map((slug) => starters.find((b) => b.slug === slug)!);
  const spines = starters.filter((b) => !FACING.includes(b.slug));
  const place = (list: typeof spines, onPhones = list.length) =>
    list.map((book, i) => (
      <li key={book.slug} className={i < onPhones ? undefined : 'spare'}>
        <span className="spine" style={spineStyle(book.title, { coverImage: `/covers/${book.slug}.svg` })}>{book.title}</span>
      </li>
    ));

  return (
    <Page>
      <section className="py-4 text-center lg:py-10">
        <h1 className="mx-auto max-w-[24ch]">One book a month, read in good company</h1>
        <p className="mx-auto my-4 max-w-[52ch] text-lg">
          A quiet library you share. Read with a small group in the general club, or start a private one for the people you choose.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          {user ? (
            <Link href="/dashboard" className="btn">Go to your dashboard</Link>
          ) : (
            <>
              <Link href="/signup" className="btn">Join the book club</Link>
              <Link href="/login" className="btn btn-quiet">I already have an account</Link>
            </>
          )}
        </div>
      </section>

      <section aria-label="Books from the starter library" className="bookcase">
        <ul className="bookshelf justify-center">
          {place(spines.slice(0, 4))}
          {facing.map((book) => (
            <li key={book.slug} className="facing">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/covers/${book.slug}.svg`} alt={`${book.title} by ${book.author}`} width={320} height={480} className="cover" />
            </li>
          ))}
          {place(spines.slice(4), 5)}
        </ul>
      </section>

      <Ornament />

      <section className="grid gap-5 md:grid-cols-2">
        <div className="sheet">
          <h2>The general club</h2>
          <p className="mt-2">
            Say which genres you like. Each month you get a book you have not had from us before, and a small group reading the
            same one.
          </p>
        </div>
        <div className="sheet">
          <h2>A private club</h2>
          <p className="mt-2">
            Start a club for friends, family or colleagues. You choose the book and the dates, and only people with your invite
            link can come in.
          </p>
        </div>
      </section>

      <section className="section mt-8">
        <h2>How a read goes</h2>
        <ol className="mt-4 grid gap-6 md:grid-cols-3">
          <li>
            <h3>The book arrives</h3>
            <p>Read it here, or download it and read it your own way.</p>
          </li>
          <li>
            <h3>You read and talk</h3>
            <p>Quote a line into the group chat. Mark spoilers so slower readers can choose when to look.</p>
          </li>
          <li>
            <h3>It goes on your shelf</h3>
            <p>The chat is kept for rereading, you rate the book, and it takes its place beside the others.</p>
          </li>
        </ol>
      </section>
    </Page>
  );
}
