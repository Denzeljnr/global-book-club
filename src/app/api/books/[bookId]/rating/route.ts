import { z } from 'zod';
import { route } from '@/server/http';
import { rateBook } from '@/server/services/ratings';

export const PUT = route(
  { access: 'member', body: z.object({ stars: z.number().int().min(1).max(5) }) },
  async ({ params, body, user }) => {
    await rateBook(user.id, z.uuid().parse(params.bookId), body.stars);
  },
);
