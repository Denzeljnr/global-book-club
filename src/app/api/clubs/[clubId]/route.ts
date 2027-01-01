import { z } from 'zod';
import { route } from '@/server/http';
import { id } from '@/server/ids';
import { allowMember, editClub, editClubSchema, handOver, leaveClub, removeMember, setInvite } from '@/server/services/clubs';
import { endRead, readSchema, removeClubBook, startRead } from '@/server/services/club-reads';

export const PATCH = route({ access: 'member', body: editClubSchema }, async ({ body, params, user }) => {
  const clubId = id(params.clubId);
  await editClub(user.id, clubId, body);
  return { next: `/clubs/${clubId}` };
});

const person = z.uuid('Choose a member.');
const action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('invite') }),
  z.object({ action: z.literal('invite_off') }),
  z.object({ action: z.literal('leave') }),
  z.object({ action: z.literal('remove'), userId: person }),
  z.object({ action: z.literal('allow'), userId: person }),
  z.object({ action: z.literal('hand_over'), userId: person }),
  z.object({ action: z.literal('start_read'), ...readSchema.shape }),
  z.object({ action: z.literal('end_read') }),
  z.object({ action: z.literal('remove_book'), bookId: z.uuid() }),
]);

/** What a Host (or, for leaving, a member) can do. Each service checks who is asking. */
export const POST = route({ access: 'member', body: action }, async ({ body, params, user }) => {
  const clubId = id(params.clubId);
  switch (body.action) {
    case 'invite': await setInvite(user.id, clubId, true); break;
    case 'invite_off': await setInvite(user.id, clubId, false); break;
    case 'leave': await leaveClub(user.id, clubId); return { next: '/clubs' };
    case 'remove': await removeMember(user.id, clubId, body.userId); break;
    case 'allow': await allowMember(user.id, clubId, body.userId); break;
    case 'hand_over': await handOver(user.id, clubId, body.userId); break;
    case 'start_read': await startRead(user.id, clubId, body); break;
    case 'end_read': await endRead(user.id, clubId); break;
    case 'remove_book': await removeClubBook(user.id, clubId, body.bookId); break;
  }
  return { next: `/clubs/${clubId}` };
});
