import { z } from 'zod';
import { route } from '@/server/http';
import { requireGroup } from '@/server/services/access';
import { realtime } from '@/server/adapters/realtime';

export const GET = route({ access: 'member' }, async ({ params, user }) => {
  const group = await requireGroup(user, z.uuid().parse(params.groupId));
  return realtime().client(group.id, group.epoch);
});
