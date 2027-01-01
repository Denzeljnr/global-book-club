import { z } from 'zod';
import { route } from '@/server/http';
import { changePassword, passwordSchema } from '@/server/services/accounts';
import { rateLimit } from '@/server/services/rate-limit';

export const PUT = route(
  {
    access: 'member',
    allowPasswordChange: true,
    body: z.object({ currentPassword: z.string().min(1, 'Enter your current password.').max(200), newPassword: passwordSchema }),
  },
  async ({ body, user, setSession }) => {
    await rateLimit(`password:${user.id}`, 10, 900);
    await setSession(await changePassword(user.id, body.currentPassword, body.newPassword));
    return { message: 'Password changed. Other devices have been signed out.' };
  },
);
