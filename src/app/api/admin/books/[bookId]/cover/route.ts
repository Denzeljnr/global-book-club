import { z } from 'zod';
import { route } from '@/server/http';
import { finishCoverUpload, resetCover } from '@/server/services/books';

const bookId = (value: string | undefined) => z.uuid().parse(value);

export const maxDuration = 60;

export const POST = route({ access: 'admin', body: z.object({ uploadId: z.uuid() }) }, async ({ body, params, user }) => {
  await finishCoverUpload(user.id, body.uploadId, bookId(params.bookId));
});

export const DELETE = route({ access: 'admin' }, async ({ params, user }) => {
  await resetCover(user.id, bookId(params.bookId));
});
