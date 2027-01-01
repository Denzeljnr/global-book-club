import { z } from 'zod';
import { route } from '@/server/http';
import { finishClubCover, resetClubCover } from '@/server/services/club-reads';

const ids = (params: Record<string, string>) => [z.uuid().parse(params.clubId), z.uuid().parse(params.bookId)] as const;

export const maxDuration = 60;

export const POST = route({ access: 'member', body: z.object({ uploadId: z.uuid() }) }, async ({ body, params, user }) => {
  await finishClubCover(user.id, ...ids(params), body.uploadId);
});

export const DELETE = route({ access: 'member' }, async ({ params, user }) => {
  await resetClubCover(user.id, ...ids(params));
});
