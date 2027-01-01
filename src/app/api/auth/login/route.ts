import { z } from 'zod';
import { safeNext } from '@/lib/clubs';
import { route } from '@/server/http';
import { logIn } from '@/server/services/accounts';
import { rateLimit } from '@/server/services/rate-limit';

export const POST = route(
  {
    access: 'public',
    body: z.object({
      email: z.string().trim().toLowerCase().min(1, 'Enter your email address.').max(200),
      password: z.string().min(1, 'Enter your password.').max(200),
      next: z.string().optional(),
    }),
  },
  async ({ body, ip, setSession }) => {
    await rateLimit(`login-ip:${ip}`, 50, 900);
    await rateLimit(`login:${ip}:${body.email}`, 10, 900);
    const user = await logIn(body.email, body.password);
    await setSession(user);
    return { next: user.mustChangePassword ? '/change-password' : (safeNext(body.next) ?? '/dashboard') };
  },
);
