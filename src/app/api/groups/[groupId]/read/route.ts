import { z } from 'zod';
import { route } from '@/server/http';
import { markRead } from '@/server/services/chat';

export const POST = route({ access: 'member' }, async ({ params, user }) => {
  await markRead(user, z.uuid().parse(params.groupId));
});
