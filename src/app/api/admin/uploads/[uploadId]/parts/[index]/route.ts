import { z } from 'zod';
import { route } from '@/server/http';
import { addUploadPart } from '@/server/services/books';
import { UPLOAD_PART_BYTES } from '@/server/books/limits';
import { AppError } from '@/server/errors';

export const PUT = route({ access: 'admin' }, async ({ request, params, user }) => {
  if (Number(request.headers.get('content-length')) > UPLOAD_PART_BYTES) throw new AppError(413, 'That part is too large.');
  const bytes = new Uint8Array(await request.arrayBuffer());
  const index = z.coerce.number().int().min(0).max(100).parse(params.index);
  await addUploadPart(user.id, z.uuid().parse(params.uploadId), index, bytes);
});
