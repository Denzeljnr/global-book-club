import { z } from 'zod';
import { route } from '@/server/http';
import { deleteMessage } from '@/server/services/chat';

export const DELETE = route({ access: 'member' }, async ({ params, user }) => {
  await deleteMessage(user, z.uuid().parse(params.messageId));
});
