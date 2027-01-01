import { z } from 'zod';
import { route } from '@/server/http';
import { finishUpload } from '@/server/services/books';

export const maxDuration = 60;

export const POST = route({ access: 'admin', body: z.object({ bookId: z.uuid() }) }, async ({ params, body, user }) =>
  finishUpload(user.id, z.uuid().parse(params.uploadId), body.bookId),
);
