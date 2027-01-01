import { z } from 'zod';
import { route } from '@/server/http';
import { changeName, deleteAccount, nameSchema } from '@/server/services/accounts';
import { rateLimit } from '@/server/services/rate-limit';

export const PATCH = route({ access: 'member', body: z.object({ name: nameSchema }) }, async ({ body, user }) => {
  await changeName(user.id, body.name);
  return { message: 'Name saved.' };
});

export const DELETE = route(
  { access: 'member', body: z.object({ password: z.string().min(1, 'Enter your password.').max(200) }) },
  async ({ body, user, setSession }) => {
    await rateLimit(`password:${user.id}`, 10, 900);
    await deleteAccount(user.id, body.password);
    await setSession(null);
    return { next: '/' };
  },
);
