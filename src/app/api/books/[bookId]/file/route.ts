import { z } from 'zod';
import { route } from '@/server/http';
import { fileResponse } from '@/server/files';
import { getBookFile } from '@/server/services/reading';

export const GET = route({ access: 'member' }, async ({ request, url, params, user }) => {
  const bookId = z.uuid().catch('00000000-0000-0000-0000-000000000000').parse(params.bookId);
  const purpose = url.searchParams.get('view') === '1' ? 'view' : 'download';
  const file = await getBookFile(user, bookId, purpose);
  if (file.url !== undefined) {
    return new Response(null, { status: 302, headers: { Location: file.url, 'Cache-Control': 'private, no-store' } });
  }
  return fileResponse(request, file.bytes, {
    'Content-Type': file.contentType,
    'Content-Disposition': `${purpose === 'view' ? 'inline' : 'attachment'}; filename="${file.filename}"`,
    'Cache-Control': 'private, no-store',
  });
});
