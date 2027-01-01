import { route } from '@/server/http';
import { fileResponse } from '@/server/files';
import { id } from '@/server/ids';
import { openCoverForModeration, openForModeration } from '@/server/services/moderation';

export const GET = route({ access: 'admin' }, async ({ request, params, user }) => {
  if (new URL(request.url).searchParams.get('part') === 'cover') {
    const cover = await openCoverForModeration(user.id, id(params.bookId));
    return new Response(new Uint8Array(cover.bytes), {
      headers: { 'Content-Type': cover.contentType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  }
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
