import type { Metadata } from 'next';
import { AdminPage } from '@/components/AdminPage';
import { requireAdmin } from '@/lib/server-user';
import { listGenres } from '@/server/services/onboarding';
import { BookForm } from '../BookForm';

export const metadata: Metadata = { title: 'Add a book' };

export default async function NewBookPage() {
  await requireAdmin();
  const genres = await listGenres();
  return (
    <AdminPage title="Add a book">
      <BookForm
        genres={genres}
        initial={{
          title: '', author: '', genreId: genres[0]?.id ?? '', description: '', coverUrl: '', coverImage: null, slug: null, externalUrl: '',
          readInApp: true, allowDownload: true, rightsBasis: 'no_file', rightsNote: '',
        }}
      />
    </AdminPage>
  );
}
