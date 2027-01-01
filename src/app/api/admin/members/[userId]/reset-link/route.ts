import { z } from 'zod';
import { route } from '@/server/http';
import { adminResetLink } from '@/server/services/admin';

export const POST = route({ access: 'admin' }, async ({ params, user }) => ({
  link: await adminResetLink(user.id, z.uuid().parse(params.userId)),
}));
