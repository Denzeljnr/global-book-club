import { z } from 'zod';
import { route } from '@/server/http';
import { emailSchema, nameSchema, passwordSchema, signUp } from '@/server/services/accounts';
import { rateLimit } from '@/server/services/rate-limit';

export const POST = route(
  { access: 'public', body: z.object({ name: nameSchema, email: emailSchema, password: passwordSchema }) },
  async ({ body, ip, setSession }) => {
    await rateLimit(`signup:${ip}`, 10, 3600);
    await setSession(await signUp(body));
    return { next: '/onboarding' };
  },
);
