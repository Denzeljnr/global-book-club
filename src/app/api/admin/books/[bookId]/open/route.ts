import { route } from '@/server/http';
import { fileResponse } from '@/server/files';
import { id } from '@/server/ids';
import { openForModeration } from '@/server/services/moderation';

export const GET = route({ access: 'admin' }, async ({ request, params, user }) => {
  const file = await openForModeration(user.id, id(params.bookId));
  if (file.url !== undefined) {
    return new Response(null, { status: 302, headers: { Location: file.url, 'Cache-Control': 'private, no-store' } });
  }
  return fileResponse(request, file.bytes, {
    'Content-Type': file.contentType,
    'Content-Disposition': `attachment; filename="${file.filename}"`,
    'Cache-Control': 'private, no-store',
  });
});
