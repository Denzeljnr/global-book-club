import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPage } from '@/components/AdminPage';
import { GenreCounts } from '@/components/GenreCounts';
import { requireAdmin } from '@/lib/server-user';
import { activeByGenre, libraryNames } from '@/server/services/book-import';
import { listGenres } from '@/server/services/onboarding';
import { Importer } from './Importer';

export const metadata: Metadata = { title: 'Import books' };

export default async function ImportPage() {
  await requireAdmin();
  const [genres, library, counts] = await Promise.all([listGenres(), libraryNames(), activeByGenre()]);
  return (
    <AdminPage title="Import books">
      <p className="mb-4 max-w-[65ch]">
        Choose book files, or paste a list of titles. Check what was found, then save them as drafts. Members see nothing
        until you <Link href="/admin/books/drafts">activate the drafts</Link>.
      </p>
      <GenreCounts genres={counts} />
      <Importer genres={genres} library={library} />
    </AdminPage>
  );
}
