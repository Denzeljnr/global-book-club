import { route } from '@/server/http';
import { startCycle } from '@/server/services/cycles';

export const maxDuration = 60;

export const POST = route({ access: 'admin' }, async ({ user }) => {
  await startCycle({ adminId: user.id });
});
