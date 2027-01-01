import { z } from 'zod';
import { route } from '@/server/http';
import { clubBookSchema, editClubBook } from '@/server/services/club-reads';

const ids = (params: Record<string, string>) => [z.uuid().parse(params.clubId), z.uuid().parse(params.bookId)] as const;

export const PATCH = route({ access: 'member', body: clubBookSchema }, async ({ body, params, user }) => {
  await editClubBook(user.id, ...ids(params), body);
});
