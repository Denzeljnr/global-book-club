import { z } from 'zod';
import { route } from '@/server/http';
import { id } from '@/server/ids';
import { reportBook } from '@/server/services/moderation';

const schema = z.object({ reason: z.string().trim().min(1, 'Say what is wrong.').max(500) });

export const POST = route({ access: 'member', body: schema }, async ({ body, params, user }) => {
  await reportBook(user, id(params.bookId), body.reason);
  return { message: 'Thank you. The site owner will review your report.' };
});
