import { z } from 'zod';
import { safeNext } from '@/lib/clubs';
import { route } from '@/server/http';
import { emailSchema, nameSchema, passwordSchema, signUp } from '@/server/services/accounts';
import { rateLimit } from '@/server/services/rate-limit';

export const POST = route(
  { access: 'public', body: z.object({ name: nameSchema, email: emailSchema, password: passwordSchema, next: z.string().optional() }) },
  async ({ body, ip, setSession }) => {
    await rateLimit(`signup:${ip}`, 10, 3600);
    // Someone arriving from an invite goes back to it; the general club stays off until they ask.
    const invite = safeNext(body.next);
    await setSession(await signUp({ ...body, inGeneralClub: invite ? false : undefined }));
    return { next: invite ?? '/onboarding' };
  },
);
