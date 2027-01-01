import { route } from '@/server/http';
import { id } from '@/server/ids';
import { uploadStartSchema } from '@/server/services/books';
import { startClubUpload } from '@/server/services/club-reads';

export const POST = route({ access: 'member', body: uploadStartSchema }, async ({ body, params, user }) =>
  startClubUpload(user.id, id(params.clubId), body.filename, body.size),
);
