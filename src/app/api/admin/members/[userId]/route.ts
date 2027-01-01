import { z } from 'zod';
import { route } from '@/server/http';
import { setSuspended } from '@/server/services/admin';

export const PATCH = route({ access: 'admin', body: z.object({ suspended: z.boolean() }) }, async ({ params, body, user }) => {
  await setSuspended(user.id, z.uuid().parse(params.userId), body.suspended);
});
