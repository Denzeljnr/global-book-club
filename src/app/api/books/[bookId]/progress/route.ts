import { z } from 'zod';
import { route } from '@/server/http';
import { saveProgress } from '@/server/services/reading';

export const PUT = route(
  {
    access: 'member',
    body: z.object({
      position: z.string().regex(/^\d{1,6}(:(0(\.\d{1,4})?|1(\.0{1,4})?))?$/),
      percent: z.number().int().min(0).max(100),
    }),
  },
  async ({ params, body, user }) => {
    await saveProgress(user, z.uuid().parse(params.bookId), body.position, body.percent);
  },
);
