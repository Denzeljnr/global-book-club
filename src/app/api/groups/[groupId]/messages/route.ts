import { z } from 'zod';
import { route } from '@/server/http';
import { listMessages, sendMessage, sendSchema } from '@/server/services/chat';

const query = z.object({ before: z.uuid().optional(), since: z.coerce.date().optional() });

export const GET = route({ access: 'member' }, async ({ url, params, user }) => {
  const parsed = query.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return new Response(null, { status: 400 });
  return listMessages(user, z.uuid().parse(params.groupId), parsed.data);
});

export const POST = route({ access: 'member', body: sendSchema }, async ({ params, body, user }) => {
  return { message: await sendMessage(user, z.uuid().parse(params.groupId), body) };
});
