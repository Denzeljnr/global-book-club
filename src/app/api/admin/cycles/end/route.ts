import { z } from 'zod';
import { route } from '@/server/http';
import { endCycle } from '@/server/services/cycles';

export const maxDuration = 60;

export const POST = route({ access: 'admin', body: z.object({ cycleId: z.uuid() }) }, async ({ user, body }) => {
  await endCycle({ adminId: user.id, cycleId: body.cycleId });
});
