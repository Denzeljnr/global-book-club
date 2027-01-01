import { route } from '@/server/http';
import { id } from '@/server/ids';
import { clubBookSchema, finishClubUpload } from '@/server/services/club-reads';

export const maxDuration = 60;

export const POST = route({ access: 'member', body: clubBookSchema }, async ({ body, params, user }) =>
  finishClubUpload(user.id, id(params.clubId), id(params.uploadId), body),
);
