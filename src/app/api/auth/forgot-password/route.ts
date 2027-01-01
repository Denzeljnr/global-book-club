import { z } from 'zod';
import { after } from 'next/server';
import { route } from '@/server/http';
import { emailSchema, requestPasswordReset } from '@/server/services/accounts';
import { rateLimit } from '@/server/services/rate-limit';

export const POST = route(
  { access: 'public', body: z.object({ email: emailSchema }) },
  async ({ body, ip }) => {
    await rateLimit(`forgot:${ip}`, 5, 3600);
    await rateLimit(`forgot-email:${body.email}`, 3, 3600);
    const { emailAvailable, deliver } = requestPasswordReset(body.email);
    after(deliver);
    return {
      message: emailAvailable
        ? 'If an account uses that email, a reset link is on its way. It works for one hour.'
        : 'Password emails are not set up. Please contact the admin for a reset link.',
    };
  },
);
