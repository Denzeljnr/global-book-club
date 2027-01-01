import { z } from 'zod';
import { route } from '@/server/http';
import { uploadStartSchema } from '@/server/services/books';
import { startClubCoverUpload } from '@/server/services/club-reads';

const ids = (params: Record<string, string>) => [z.uuid().parse(params.clubId), z.uuid().parse(params.bookId)] as const;

export const POST = route({ access: 'member', body: uploadStartSchema }, async ({ body, params, user }) =>
  startClubCoverUpload(user.id, ...ids(params), body.filename, body.size),
);
