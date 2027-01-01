import { z } from 'zod';
import { route } from '@/server/http';
import { listPassages } from '@/server/services/passages';

const where = z.object({
  chapter: z.coerce.number().int().min(0).max(5000).optional(),
  page: z.coerce.number().int().min(1).max(100_000).optional(),
});

export const GET = route({ access: 'member' }, async ({ url, params, user }) => {
  const at = where.catch({}).parse(Object.fromEntries(url.searchParams));
  return { passages: await listPassages(user, z.uuid().parse(params.groupId), at) };
});
