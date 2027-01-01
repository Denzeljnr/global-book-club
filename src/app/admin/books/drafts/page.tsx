import type { Metadata } from 'next';
import Link from 'next/link';
import { AdminPage } from '@/components/AdminPage';
import { GenreCounts } from '@/components/GenreCounts';
import { requireAdmin } from '@/lib/server-user';
import { activeByGenre, listDrafts } from '@/server/services/book-import';
import { DraftList } from './DraftList';

export const metadata: Metadata = { title: 'Drafts' };

export default async function DraftsPage() {
  await requireAdmin();
  const [drafts, counts] = await Promise.all([listDrafts(), activeByGenre()]);
  return (
    <AdminPage title="Drafts">
      <p className="mb-4 max-w-[65ch]">Imported books that members cannot see yet. Tick the ones you have checked, then activate them.</p>
      <GenreCounts genres={counts} />
      <p className="mb-3"><Link href="/admin/books/import" className="linkish">Import more books</Link></p>
      <DraftList
        drafts={drafts.map(({ genre, file, rightsBasis, ...book }) => ({
          ...book,
          genre: genre.name,
          state: file ? `${file.fileType.toUpperCase()} file` : rightsBasis === 'no_file' ? 'Details only' : 'File not uploaded yet',
        }))}
      />
    </AdminPage>
  );
}
