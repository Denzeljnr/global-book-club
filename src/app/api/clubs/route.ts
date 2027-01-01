import { route } from '@/server/http';
import { createClub, createClubSchema } from '@/server/services/clubs';

export const POST = route({ access: 'member', body: createClubSchema }, async ({ body, user }) => {
  const club = await createClub(user.id, body);
  return { next: `/clubs/${club.id}` };
});
