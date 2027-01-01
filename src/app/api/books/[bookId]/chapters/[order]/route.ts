import { z } from 'zod';
import { route } from '@/server/http';
import { getChapter } from '@/server/services/reading';

const schema = z.object({ bookId: z.uuid(), order: z.coerce.number().int().min(0).max(100_000) });

export const GET = route({ access: 'member' }, async ({ params, user }) => {
  const parsed = schema.safeParse(params);
  if (!parsed.success) return new Response(null, { status: 404 });
  return getChapter(user, parsed.data.bookId, parsed.data.order);
});
