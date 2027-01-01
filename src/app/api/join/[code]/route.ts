import { route } from '@/server/http';
import { joinClub } from '@/server/services/clubs';

export const POST = route({ access: 'member' }, async ({ params, user, ip }) => {
  const { clubId } = await joinClub(user.id, String(params.code), ip);
  return { next: `/clubs/${clubId}` };
});
