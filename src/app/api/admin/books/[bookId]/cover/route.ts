import { z } from 'zod';
import { route } from '@/server/http';
import { setCover } from '@/server/services/books';
import { MAX_COVER_BYTES } from '@/server/books/limits';
import { AppError } from '@/server/errors';

export const PUT = route({ access: 'admin' }, async ({ request, params, user }) => {
  if (Number(request.headers.get('content-length')) > MAX_COVER_BYTES) {
    throw new AppError(413, 'Cover images can be at most 1 MB.');
  }
  await setCover(user.id, z.uuid().parse(params.bookId), new Uint8Array(await request.arrayBuffer()));
});
