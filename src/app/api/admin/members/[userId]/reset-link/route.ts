import { z } from 'zod';
import { route } from '@/server/http';
import { adminResetLink, resetLinkSchema } from '@/server/services/admin';

export const POST = route({ access: 'admin', body: resetLinkSchema }, async ({ body, params, user }) => ({
  link: await adminResetLink(user.id, z.uuid().parse(params.userId), body.reason),
}));
