import { z } from 'zod';
import { route } from '@/server/http';
import { reportMessage } from '@/server/services/chat';

export const POST = route(
  { access: 'member', body: z.object({ reason: z.string().trim().min(3, 'Say briefly what is wrong.').max(500) }) },
  async ({ params, body, user }) => {
    await reportMessage(user, z.uuid().parse(params.messageId), body.reason);
  },
);
