import { route } from '@/server/http';
import { startUpload, uploadStartSchema } from '@/server/services/books';

export const POST = route({ access: 'admin', body: uploadStartSchema }, async ({ body, user }) =>
  startUpload(user.id, body.filename, body.size),
);
