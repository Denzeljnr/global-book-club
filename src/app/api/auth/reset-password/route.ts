import { z } from 'zod';
import { route } from '@/server/http';
import { passwordSchema, resetPassword } from '@/server/services/accounts';
import { rateLimit } from '@/server/services/rate-limit';

export const POST = route(
  { access: 'public', body: z.object({ token: z.string().min(1).max(200), password: passwordSchema }) },
  async ({ body, ip, setSession }) => {
    await rateLimit(`reset:${ip}`, 10, 3600);
    await resetPassword(body.token, body.password);
    await setSession(null);
    return { next: '/login?reset=1' };
  },
);
