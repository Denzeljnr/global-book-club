import { route } from '@/server/http';
import { id } from '@/server/ids';
import { clubActionSchema, ownerClubAction } from '@/server/services/clubs';

export const POST = route({ access: 'admin', body: clubActionSchema }, async ({ body, params, user }) => {
  await ownerClubAction(user.id, id(params.clubId), body);
  return { next: '/admin/clubs' };
});
