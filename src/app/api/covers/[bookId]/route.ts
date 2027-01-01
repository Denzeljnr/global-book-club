import { z } from 'zod';
import { route } from '@/server/http';
import { getCover } from '@/server/services/books';
import { notFound } from '@/server/errors';

export const GET = route({ access: 'member' }, async ({ params, user }) => {
  const id = z.uuid().safeParse(params.bookId);
  const cover = id.success ? await getCover(user, id.data) : null;
  if (!cover) throw notFound('That cover');
  return new Response(new Uint8Array(cover.bytes), {
    headers: {
      'Content-Type': cover.contentType,
      // A club's cover is checked again every time, so that leaving the club takes effect at once.
      'Cache-Control': cover.private ? 'private, no-cache' : 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
