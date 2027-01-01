import { route } from '@/server/http';
import { id } from '@/server/ids';
import { receiveUpload } from '@/server/services/books';
import { MAX_FILE_BYTES } from '@/server/books/limits';
import { AppError } from '@/server/errors';

/** Stands in for a signed storage address when there is no Supabase (local development). */
export const PUT = route({ access: 'member' }, async ({ request, params, user }) => {
  if (Number(request.headers.get('content-length')) > MAX_FILE_BYTES) throw new AppError(413, 'Files can be at most 15 MB.');
  // Only the person who started the upload can send it.
  await receiveUpload(user.id, id(params.uploadId), new Uint8Array(await request.arrayBuffer()));
});
