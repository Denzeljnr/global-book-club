import { z } from 'zod';
import { route } from '@/server/http';
import { setGeneralClub } from '@/server/services/onboarding';

export const PUT = route({ access: 'member', body: z.object({ takePart: z.boolean() }) }, async ({ body, user }) => {
  await setGeneralClub(user.id, body.takePart);
  return { next: '/dashboard' };
});
