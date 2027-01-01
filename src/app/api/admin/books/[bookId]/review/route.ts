import { z } from 'zod';
import { route } from '@/server/http';
import { id } from '@/server/ids';
import { dismissBookReports, removeBookForViolation } from '@/server/services/moderation';

const schema = z.object({ action: z.enum(['dismiss', 'remove']) });

export const POST = route({ access: 'admin', body: schema }, async ({ body, params, user }) => {
  if (body.action === 'dismiss') await dismissBookReports(user.id, id(params.bookId));
  else await removeBookForViolation(user.id, id(params.bookId));
});
