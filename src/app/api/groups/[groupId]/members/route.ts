import { z } from 'zod';
import { route } from '@/server/http';
import { listTaggable } from '@/server/services/chat';

export const GET = route({ access: 'member' }, async ({ params, user }) => ({
  members: await listTaggable(user, z.uuid().parse(params.groupId)),
}));
