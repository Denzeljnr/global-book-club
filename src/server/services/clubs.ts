// Private clubs: applying, inviting, joining and leaving. Everything that changes who is in a club
// (and therefore who has an assignment) runs inside withCycleLock.
import { randomBytes, randomInt } from 'node:crypto';
import { z } from 'zod';
import { db, isUniqueViolation, type Tx } from '../db';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import { myClub, requireClub, requireHost } from './access';
import { audit } from './audit';
import { getSettings, withCycleLock } from './cycles';
import { assignClubRead } from './club-reads';
import { rateLimit } from './rate-limit';
import { CLUB_COLOURS, CLUB_EMBLEMS, limitsFor } from '@/lib/clubs';

const details = {
  name: z.string().trim().min(3, 'Give the club a name of at least 3 characters.').max(60),
  description: z.string().trim().min(10, 'Say what the club is about in a sentence or two.').max(500),
};
export const createClubSchema = z.object({
  ...details,
  acceptRules: z.union([z.literal(true), z.literal('on')], { message: 'Accept the Host rules to start a club.' }),
});
export const editClubSchema = z.object({
  ...details,
  colour: z.enum(CLUB_COLOURS.map(([value]) => value) as [string, ...string[]]),
  emblem: z.enum(CLUB_EMBLEMS),
});

const newCode = () => randomBytes(9).toString('base64url');
const pick = <T>(list: readonly T[]) => list[randomInt(list.length)]!;

export async function createClub(userId: string, input: { name: string; description: string }) {
  await rateLimit(`club:${userId}`, 5, 86_400);
  const auto = (await getSettings()).autoApproveClubs;
  try {
    return await db().club.create({
      data: {
        hostId: userId,
        name: input.name,
        description: input.description,
        colour: pick(CLUB_COLOURS)[0],
        emblem: pick(CLUB_EMBLEMS),
        status: auto ? 'active' : 'pending',
        autoApproved: auto,
        approvedAt: auto ? new Date() : null,
        inviteCode: auto ? newCode() : null,
        members: { create: { userId } },
      },
      select: { id: true, status: true },
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('You already host a club. Each person can host one.');
    throw error;
  }
}

export async function editClub(userId: string, clubId: string, input: z.infer<typeof editClubSchema>) {
  await requireHost(userId, clubId);
  await db().club.update({ where: { id: clubId }, data: input });
}

/** Makes a new invite code (the old one stops working), or switches inviting off. */
export async function setInvite(userId: string, clubId: string, on: boolean) {
  const club = await requireHost(userId, clubId);
  if (club.status !== 'active') throw conflict('Invitations are off while the club is not active.');
  await db().club.update({ where: { id: clubId }, data: { inviteCode: on ? newCode() : null } });
}

/** All that a person holding an invite link may learn before joining. */
export async function findInvite(code: string, ip: string) {
  // Codes are long and random; this stops anyone trying them in bulk. Friends opening a link
  // may share one address, so the limit is generous.
  await rateLimit(`invite-view:${ip}`, 100, 600);
  return db().club.findFirst({
    where: { inviteCode: code, status: { in: ['active', 'paused'] } },
    select: { id: true, name: true, description: true, colour: true, emblem: true, status: true },
  });
}

export async function joinClub(userId: string, code: string, ip: string) {
  await rateLimit(`invite:${ip}`, 30, 600);
  await rateLimit(`join:${userId}`, 20, 600);
  return withCycleLock(async (tx) => {
    // Inside the lock, so two people cannot both take the last place.
    const club = await tx.club.findFirst({ where: { inviteCode: code, status: { in: ['active', 'paused'] } } });
    if (!club) throw notFound('That invitation');
    const membership = await tx.clubMember.findUnique({ where: { clubId_userId: { clubId: club.id, userId } } });
    if (membership?.status === 'active') return { clubId: club.id };
    if (membership?.status === 'removed') throw forbidden('The Host removed you from this club. Ask them to allow you back.');
    if (club.status !== 'active') throw conflict('This club is paused and cannot take new members at the moment.');
    const members = await tx.clubMember.count({ where: { clubId: club.id, status: 'active' } });
    if (members >= limitsFor(club).members) throw conflict('This club is full.');
    await tx.clubMember.upsert({
      where: { clubId_userId: { clubId: club.id, userId } },
      create: { clubId: club.id, userId },
      update: { status: 'active', joinedAt: new Date() },
    });
    // New members get the current book and chat straight away.
    await assignClubRead(tx, club.id, userId);
    return { clubId: club.id };
  });
}

/** Whoever loses access must not keep hearing the live channel. */
export const renewChannels = (tx: Tx, clubId: string) =>
  tx.club.update({ where: { id: clubId }, data: { realtimeEpoch: { increment: 1 } } });

async function endMembership(tx: Tx, clubId: string, userId: string, status: 'left' | 'removed') {
  const changed = await tx.clubMember.updateMany({ where: { clubId, userId, status: 'active' }, data: { status } });
  if (!changed.count) throw notFound('That member');
  await renewChannels(tx, clubId);
}

export async function leaveClub(userId: string, clubId: string) {
  const club = await requireClub(userId, clubId);
  if (club.isHost) throw conflict('Hand over hosting before you leave your club.');
  await withCycleLock((tx) => endMembership(tx, clubId, userId, 'left'));
}

export async function removeMember(hostId: string, clubId: string, userId: string) {
  await requireHost(hostId, clubId);
  if (userId === hostId) throw badRequest('Hand over hosting first.');
  await withCycleLock((tx) => endMembership(tx, clubId, userId, 'removed'));
}

/** Lets a removed member use the invite link again. */
export async function allowMember(hostId: string, clubId: string, userId: string) {
  await requireHost(hostId, clubId);
  const changed = await db().clubMember.updateMany({ where: { clubId, userId, status: 'removed' }, data: { status: 'left' } });
  if (!changed.count) throw notFound('That member');
}

/** Makes an existing member the Host. Used by the Host, and by the site owner. */
export async function makeHost(tx: Tx, clubId: string, userId: string) {
  const member = await tx.clubMember.findFirst({
    where: { clubId, userId, status: 'active', user: { suspendedAt: null } },
    select: { userId: true },
  });
  if (!member) throw badRequest('Choose a current member of the club.');
  try {
    await tx.club.update({ where: { id: clubId }, data: { hostId: userId } });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict('That person already hosts another club.');
    throw error;
  }
}

export async function handOver(hostId: string, clubId: string, userId: string) {
  await requireHost(hostId, clubId);
  await withCycleLock((tx) => makeHost(tx, clubId, userId));
}

/** A Host who is banned or deletes their account leaves the club paused until there is a new one. */
export async function pauseClubsWithoutHost(userId: string) {
  await db().club.updateMany({
    where: { hostId: userId, status: { in: ['active', 'pending'] } },
    data: { status: 'paused', reason: 'The Host can no longer run this club. A new Host is needed.' },
  });
  await db().club.updateMany({
    where: { members: { some: { userId, status: 'active' } } },
    data: { realtimeEpoch: { increment: 1 } },
  });
}

/** The clubs on a person's "My clubs" page, including any application they are waiting on. */
export function myClubs(userId: string) {
  return db().club.findMany({
    where: { OR: [myClub(userId), { hostId: userId, status: 'rejected' }] },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true, name: true, description: true, colour: true, emblem: true, status: true, reason: true, hostId: true,
      _count: { select: { members: { where: { status: 'active' } } } },
    },
  });
}

// ---- The site owner. Every action is logged. ----

export async function reviewClub(adminId: string, clubId: string, approve: boolean, reason?: string) {
  if (!approve && !reason?.trim()) throw badRequest('Give a reason, so the applicant knows why.');
  const changed = await db().club.updateMany({
    where: { id: clubId, status: 'pending' },
    data: approve
      ? { status: 'active', approvedAt: new Date(), inviteCode: newCode(), reason: null }
      : { status: 'rejected', reason: reason!.trim() },
  });
  if (!changed.count) throw notFound('That application');
  await audit(adminId, approve ? 'club.approve' : 'club.reject', clubId);
}

export const clubActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve') }),
  z.object({ action: z.literal('reject'), reason: z.string().trim().min(1, 'Give a reason.').max(500) }),
  z.object({ action: z.literal('warn'), reason: z.string().trim().min(1, 'Write the warning.').max(500) }),
  z.object({ action: z.literal('pause'), reason: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal('unpause') }),
  z.object({ action: z.literal('close') }),
  z.object({ action: z.literal('host'), userId: z.uuid('Choose a member.') }),
  z.object({
    action: z.literal('limits'),
    memberLimit: z.coerce.number().int().min(1).max(1000),
    bookLimit: z.union([z.literal(''), z.coerce.number().int().min(0).max(1000)]),
    storageLimitMb: z.coerce.number().int().min(1).max(1000),
  }),
]);

export async function ownerClubAction(adminId: string, clubId: string, input: z.infer<typeof clubActionSchema>) {
  if (input.action === 'approve') return reviewClub(adminId, clubId, true);
  if (input.action === 'reject') return reviewClub(adminId, clubId, false, input.reason);
  await withCycleLock(async (tx) => {
    const club = await tx.club.findFirst({
      where: { id: clubId, status: { in: ['active', 'paused'] } },
      select: { status: true, inviteCode: true, host: { select: { suspendedAt: true } } },
    });
    if (!club) throw notFound('That club');
    switch (input.action) {
      case 'warn':
        await tx.hostWarning.create({ data: { clubId, message: input.reason } });
        break;
      case 'pause':
        await tx.club.update({ where: { id: clubId }, data: { status: 'paused', reason: input.reason || null } });
        break;
      case 'unpause':
        if (!club.host || club.host.suspendedAt) throw conflict('Choose a new Host before restarting this club.');
        await tx.club.update({
          where: { id: clubId },
          data: { status: 'active', reason: null, inviteCode: club.inviteCode ?? newCode() },
        });
        break;
      case 'close':
        await tx.club.update({ where: { id: clubId }, data: { status: 'closed', inviteCode: null } });
        await tx.cycle.updateMany({ where: { clubId, status: 'active' }, data: { status: 'archived' } });
        await tx.group.updateMany({ where: { cycle: { clubId }, archivedAt: null }, data: { archivedAt: new Date() } });
        await renewChannels(tx, clubId);
        break;
      case 'host':
        await makeHost(tx, clubId, input.userId);
        break;
      case 'limits':
        await tx.club.update({
          where: { id: clubId },
          data: {
            memberLimit: input.memberLimit,
            bookLimit: input.bookLimit === '' ? null : input.bookLimit,
            storageLimitMb: input.storageLimitMb,
          },
        });
        break;
    }
    await audit(adminId, `club.${input.action}`, clubId, tx);
  });
}
