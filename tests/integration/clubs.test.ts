import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { startCycle } from '@/server/services/cycles';
import { attachFile, startUpload } from '@/server/services/books';
import {
  allowMember, createClub, findInvite, handOver, joinClub, leaveClub, ownerClubAction, removeMember, setInvite,
} from '@/server/services/clubs';
import { endRead, ensureClubReads, finishClubUpload, startClubUpload, startRead } from '@/server/services/club-reads';
import { deleteMessage, listMessages, listTaggable, reportMessage, sendMessage, sendSchema } from '@/server/services/chat';
import { getDashboard, listDiscussions } from '@/server/services/dashboard';
import { getBookFile, openReader } from '@/server/services/reading';
import { reportBook, removeBookForViolation, openForModeration, dismissBookReports } from '@/server/services/moderation';
import { dismissReport, getMember, listReports, overview, setSuspended } from '@/server/services/admin';
import { findGroups } from '@/server/services/search';
import { getClubPage } from '@/server/services/club-view';
import { setGeneralClub } from '@/server/services/onboarding';
import { topicFor } from '@/server/adapters/realtime';
import { GET as messagesRoute, POST as postRoute } from '@/app/api/groups/[groupId]/messages/route';
import { GET as membersRoute } from '@/app/api/groups/[groupId]/members/route';
import { GET as passagesRoute } from '@/app/api/groups/[groupId]/passages/route';
import { GET as realtimeRoute } from '@/app/api/groups/[groupId]/realtime/route';
import { GET as streamRoute } from '@/app/api/groups/[groupId]/stream/route';
import { POST as readRoute } from '@/app/api/groups/[groupId]/read/route';
import { GET as fileRoute } from '@/app/api/books/[bookId]/file/route';
import { GET as chapterRoute } from '@/app/api/books/[bookId]/chapters/[order]/route';
import { PUT as progressRoute } from '@/app/api/books/[bookId]/progress/route';
import { POST as bookReportRoute } from '@/app/api/books/[bookId]/report/route';
import { DELETE as messageRoute } from '@/app/api/messages/[messageId]/route';
import { POST as messageReportRoute } from '@/app/api/messages/[messageId]/report/route';
import { POST as clubRoute, PATCH as clubEditRoute } from '@/app/api/clubs/[clubId]/route';
import { POST as uploadRoute } from '@/app/api/clubs/[clubId]/uploads/route';
import { POST as ownerRoute } from '@/app/api/admin/clubs/[clubId]/route';
import { POST as reviewRoute } from '@/app/api/admin/books/[bookId]/review/route';
import { GET as openRoute } from '@/app/api/admin/books/[bookId]/open/route';
import { backup, restore } from '../../scripts/backup-lib';
import { createBooks, createMember, cookieFor, genreIds, params, request, resetDatabase } from '../helpers';
import { epub, pdf } from '../fixtures';

beforeEach(resetDatabase);
afterAll(disconnectDb);

type Person = Awaited<ReturnType<typeof createMember>>;
const ip = () => `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.1`;
const today = () => new Date().toISOString().slice(0, 10);
const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const say = (content: string) => sendSchema.parse({ content, clientId: randomUUID() });
const club = (id: string) => db().club.findUniqueOrThrow({ where: { id } });

const admin = () => createMember({ role: 'admin', name: 'Owner' });

async function openClub(owner: Person, host: Person, name: string) {
  const { id } = await createClub(host.id, { name, description: `All about ${name}.` });
  await ownerClubAction(owner.id, id, { action: 'approve' });
  return { id, code: (await club(id)).inviteCode! };
}

/** The Host uploads a book, and the club reads it. */
async function upload(host: Person, clubId: string, title: string, file: Buffer, name = 'b.epub') {
  const started = await startClubUpload(host.id, clubId, name, file.length);
  await db().upload.update({ where: { id: started.uploadId }, data: { bytes: new Uint8Array(file) } });
  const [genreId] = await genreIds('mystery');
  return finishClubUpload(host.id, clubId, started.uploadId, { title, author: 'A. Host', genreId: genreId!, description: 'x' });
}

const book = (title: string) => epub([`<h1>${title}</h1><p>The secret words of ${title}.</p>`]);

const read = async (host: Person, clubId: string, bookId: string) => {
  await startRead(host.id, clubId, { bookId, startsOn: today(), endsOn: later(20) });
  return db().group.findFirstOrThrow({ where: { bookId, cycle: { clubId } } });
};

async function twoClubs() {
  const owner = await admin();
  const [hostA, memberA, hostB, memberB] = [
    await createMember({ name: 'Hana' }), await createMember({ name: 'Ari' }),
    await createMember({ name: 'Hugo' }), await createMember({ name: 'Bea' }),
  ];
  const make = async (host: Person, member: Person, name: string) => {
    const made = await openClub(owner, host, name);
    await joinClub(member.id, made.code, ip());
    const { bookId } = await upload(host, made.id, `${name} book`, await book(name));
    const group = await read(host, made.id, bookId);
    const message = await sendMessage(member, group.id, say(`private words of ${name}`));
    return { ...made, bookId, groupId: group.id, messageId: message.id };
  };
  return { owner, hostA, memberA, hostB, memberB, a: await make(hostA, memberA, 'Alpha'), b: await make(hostB, memberB, 'Beta') };
}

describe('one club cannot reach another', () => {
  it('refuses every route, file and live channel to outsiders, including their Host and the site owner', async () => {
    const { owner, hostA, memberA, a, b } = await twoClubs();
    for (const person of [hostA, memberA, owner]) {
      const cookie = await cookieFor(person);
      const get = (path = '/x') => request('GET', path, { cookie });
      const send = (method: string, body: unknown) => request(method, '/x', { cookie, body });
      const group = params({ groupId: b.groupId });
      const bookParams = params({ bookId: b.bookId });
      const responses = {
        messages: await messagesRoute(get(), group),
        post: await postRoute(send('POST', { content: 'hi', clientId: randomUUID() }), group),
        members: await membersRoute(get(), group),
        passages: await passagesRoute(get('/x?chapter=0'), group),
        realtime: await realtimeRoute(get(), group),
        stream: await streamRoute(get(), group),
        markRead: await readRoute(send('POST', {}), group),
        file: await fileRoute(get(), bookParams),
        chapter: await chapterRoute(get(), params({ bookId: b.bookId, order: '0' })),
        progress: await progressRoute(send('PUT', { position: '0:0', percent: 1 }), bookParams),
        reportBook: await bookReportRoute(send('POST', { reason: 'x' }), bookParams),
        reportMessage: await messageReportRoute(send('POST', { reason: 'not kind' }), params({ messageId: b.messageId })),
        deleteMessage: await messageRoute(send('DELETE', {}), params({ messageId: b.messageId })),
        edit: await clubEditRoute(send('PATCH', { name: 'Taken', description: 'Taken over by another', colour: '#1f4d3a', emblem: 'owl' }), params({ clubId: b.id })),
        invite: await clubRoute(send('POST', { action: 'invite' }), params({ clubId: b.id })),
        endRead: await clubRoute(send('POST', { action: 'end_read' }), params({ clubId: b.id })),
        removeBook: await clubRoute(send('POST', { action: 'remove_book', bookId: b.bookId }), params({ clubId: b.id })),
        upload: await uploadRoute(send('POST', { filename: 'x.epub', size: 10, rightsConfirmed: true }), params({ clubId: b.id })),
      };
      for (const [name, response] of Object.entries(responses)) expect(response.status, `${name} for ${person.name}`).toBe(404);
      await expect(getClubPage(person.id, b.id)).rejects.toThrow(/could not be found/);
    }
    // Their own club's address with the other club's ids is no better.
    const cookie = await cookieFor(hostA);
    const act = (body: unknown) => clubRoute(request('POST', '/x', { cookie, body }), params({ clubId: a.id }));
    expect((await act({ action: 'remove_book', bookId: b.bookId })).status).toBe(404);
    await endRead(hostA.id, a.id);
    expect((await act({ action: 'start_read', bookId: b.bookId, startsOn: today(), endsOn: later(9) })).status).toBe(404);
    const hostB = await db().user.findFirstOrThrow({ where: { name: 'Hugo' } });
    expect((await act({ action: 'remove', userId: hostB.id })).status).toBe(404);
    expect((await listDiscussions(memberA.id)).map((d) => d.groupId)).toEqual([a.groupId]);
    expect((await listTaggable(memberA, a.groupId)).map((m) => m.name)).toEqual(['Hana']);
    expect(await db().message.count({ where: { groupId: b.groupId } })).toBe(1);
  });

  it('keeps the owner tools from Hosts', async () => {
    const { hostA, b } = await twoClubs();
    const cookie = await cookieFor(hostA);
    const post = (body: unknown) => request('POST', '/x', { cookie, body });
    expect((await ownerRoute(post({ action: 'close' }), params({ clubId: b.id }))).status).toBe(403);
    expect((await reviewRoute(post({ action: 'remove' }), params({ bookId: b.bookId }))).status).toBe(403);
    expect((await openRoute(request('GET', '/x', { cookie }), params({ bookId: b.bookId }))).status).toBe(403);
  });

  it('shows the owner no private chats, and only the reported message', async () => {
    const { owner, memberB, hostB, a, b } = await twoClubs();
    expect((await findGroups('', '', '', 'newest', 1)).total).toBe(0);
    expect((await getMember(memberB.id)).assignments).toEqual([]);
    expect((await overview()).activeGroups).toBe(0);
    await sendMessage(hostB, b.groupId, say('unreported words'));
    await reportMessage(hostB, b.messageId, 'unkind');
    const reports = await listReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]!.message).toMatchObject({ content: 'private words of Beta', club: 'Beta', group: null, quote: null });
    expect(JSON.stringify(reports)).not.toMatch(/unreported|private words of Alpha|b book/);
    expect(JSON.stringify(reports)).not.toContain(a.groupId);

    // The Host removing it does not take it away from the owner.
    await deleteMessage(hostB, b.messageId);
    expect((await listMessages(memberB, b.groupId)).messages[0]).toMatchObject({ deleted: true, content: '' });
    expect((await listReports())[0]!.message.content).toBe('private words of Beta');
    await deleteMessage(owner, b.messageId);
    expect(await listReports()).toEqual([]);
    expect((await db().message.findUniqueOrThrow({ where: { id: b.messageId } })).content).toBe('');
    expect((await club(b.id)).strikeAt).not.toBeNull();
  });

  it('wipes a kept message once the owner dismisses the report', async () => {
    const { owner, memberA, hostA, a } = await twoClubs();
    await reportMessage(hostA, a.messageId, 'x');
    await deleteMessage(memberA, a.messageId);
    await dismissReport(owner.id, (await listReports())[0]!.id);
    expect((await db().message.findUniqueOrThrow({ where: { id: a.messageId } })).content).toBe('');
  });
});

describe('applying and joining', () => {
  it('waits for approval, gives a reason when refused, and opens at once when approval is automatic', async () => {
    const owner = await admin();
    const host = await createMember();
    const { id } = await createClub(host.id, { name: 'Quiet Readers', description: 'Slow books only.' });
    expect(await club(id)).toMatchObject({ status: 'pending', inviteCode: null });
    await expect(createClub(host.id, { name: 'Second', description: 'A second club.' })).rejects.toThrow(/already host/);
    await expect(ownerClubAction(owner.id, id, { action: 'reject', reason: '' })).rejects.toThrow(/reason/i);
    await ownerClubAction(owner.id, id, { action: 'reject', reason: 'Too vague.' });
    expect(await club(id)).toMatchObject({ status: 'rejected', reason: 'Too vague.' });

    await db().appSetting.upsert({ where: { id: 1 }, create: { id: 1, autoApproveClubs: true }, update: { autoApproveClubs: true } });
    const second = await createClub(host.id, { name: 'Quieter Readers', description: 'Slower books only.' });
    expect(await club(second.id)).toMatchObject({ status: 'active', autoApproved: true });
    expect(await db().auditLog.count({ where: { action: 'club.reject' } })).toBe(1);
  });

  it('holds automatically approved clubs to 15 members and 3 books until a clean month has passed', async () => {
    await db().appSetting.upsert({ where: { id: 1 }, create: { id: 1, autoApproveClubs: true }, update: { autoApproveClubs: true } });
    const host = await createMember();
    const { id } = await createClub(host.id, { name: 'New Club', description: 'Just starting out.' });
    const code = (await club(id)).inviteCode!;
    for (let i = 0; i < 14; i++) await joinClub((await createMember()).id, code, ip());
    const extra = await createMember();
    await expect(joinClub(extra.id, code, ip())).rejects.toThrow(/full/);
    for (let i = 1; i <= 3; i++) await upload(host, id, `Book ${i}`, await book(`B${i}`));
    await expect(upload(host, id, 'Book 4', await book('B4'))).rejects.toThrow(/3 uploaded books/);

    await db().club.update({ where: { id }, data: { approvedAt: new Date(Date.now() - 31 * 86_400_000) } });
    await joinClub(extra.id, code, ip());
    await upload(host, id, 'Book 4', await book('B4'));
    // An upheld report keeps the starting limits.
    await db().club.update({ where: { id }, data: { strikeAt: new Date() } });
    await expect(joinClub((await createMember()).id, code, ip())).rejects.toThrow(/full/);
  });

  it("applies the owner's limits, and gives the last place to only one of two people", async () => {
    const owner = await admin();
    const host = await createMember();
    const { id, code } = await openClub(owner, host, 'Tiny');
    await ownerClubAction(owner.id, id, { action: 'limits', memberLimit: 2, bookLimit: '', storageLimitMb: 1 });
    const results = await Promise.allSettled([
      joinClub((await createMember()).id, code, ip()),
      joinClub((await createMember()).id, code, ip()),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db().clubMember.count({ where: { clubId: id, status: 'active' } })).toBe(2);
    await expect(startClubUpload(host.id, id, 'big.txt', 2 * 1024 * 1024)).rejects.toThrow(/1 MB/);
  });

  it('stops the old link when it is replaced or switched off, and limits guessing', async () => {
    const owner = await admin();
    const host = await createMember();
    const { id, code } = await openClub(owner, host, 'Links');
    await setInvite(host.id, id, true);
    const fresh = (await club(id)).inviteCode!;
    expect(fresh).not.toBe(code);
    const person = await createMember();
    await expect(joinClub(person.id, code, ip())).rejects.toThrow(/invitation could not be found/);
    await setInvite(host.id, id, false);
    await expect(joinClub(person.id, fresh, ip())).rejects.toThrow(/invitation could not be found/);
    const guesser = ip();
    const attempts = [];
    for (let i = 0; i < 32; i++) attempts.push(await joinClub((await createMember()).id, `guess${i}xxxx`, guesser).catch((e) => e.status));
    expect(attempts.at(-1)).toBe(429);
  });

  it('does not use up join attempts when friends on one connection look at the link', async () => {
    const owner = await admin();
    const { code } = await openClub(owner, await createMember(), 'Shared');
    const address = ip();
    for (let i = 0; i < 40; i++) await findInvite(code, address);
    await expect(joinClub((await createMember()).id, code, address)).resolves.toBeDefined();
  });

  it('keeps removed members out until the Host allows them, and changes the live channel', async () => {
    const { hostA, memberA, a } = await twoClubs();
    const before = topicFor(a.groupId, (await club(a.id)).realtimeEpoch);
    await removeMember(hostA.id, a.id, memberA.id);
    expect(topicFor(a.groupId, (await club(a.id)).realtimeEpoch)).not.toBe(before);
    await expect(listMessages(memberA, a.groupId)).rejects.toThrow(/could not be found/);
    await expect(getBookFile(memberA, a.bookId, 'download')).rejects.toThrow(/could not be found/);
    expect((await getDashboard(memberA.id)).clubReads).toEqual([]);
    await expect(joinClub(memberA.id, a.code, ip())).rejects.toThrow(/removed/);
    await allowMember(hostA.id, a.id, memberA.id);
    await joinClub(memberA.id, a.code, ip());
    expect((await listMessages(memberA, a.groupId)).messages).toHaveLength(1);

    await leaveClub(memberA.id, a.id);
    await expect(listMessages(memberA, a.groupId)).rejects.toThrow(/could not be found/);
    await expect(leaveClub(hostA.id, a.id)).rejects.toThrow(/Hand over/);
  });
});

describe('reading together', () => {
  it('gives late joiners the book and chat, and archives at the end date', async () => {
    const { a, hostA } = await twoClubs();
    const late = await createMember();
    await joinClub(late.id, a.code, ip());
    expect((await openReader(late, a.bookId)).book.title).toBe('Alpha book');
    expect((await listMessages(late, a.groupId)).messages).toHaveLength(1);
    await expect(startRead(hostA.id, a.id, { bookId: a.bookId, startsOn: today(), endsOn: later(3) })).rejects.toThrow(/already has a read/);

    await ensureClubReads(new Date(Date.now() + 25 * 86_400_000));
    expect((await listMessages(late, a.groupId)).archived).toBe(true);
    await expect(sendMessage(late, a.groupId, say('too late'))).rejects.toThrow(/archived/);
    const dashboard = await getDashboard(late.id);
    expect(dashboard.history.map((h) => h.cycleLabel)).toEqual(['Alpha']);
  });

  it('waits for the start date, and offers the starter library without counting it', async () => {
    const owner = await admin();
    const host = await createMember();
    const { id } = await openClub(owner, host, 'Later');
    const [starter] = await createBooks('poetry', 1);
    await db().book.update({ where: { id: starter!.id }, data: { slug: 'starter-one', rightsBasis: 'public_domain' } });
    const [adminOnly] = await createBooks('poetry', 1, 'licensed');
    const start = { startsOn: later(3), endsOn: later(30) };
    await expect(startRead(host.id, id, { bookId: adminOnly!.id, ...start })).rejects.toThrow(/could not be found/);
    await startRead(host.id, id, { bookId: starter!.id, ...start });
    expect(await db().assignment.count()).toBe(0);
    await ensureClubReads(new Date(Date.now() + 4 * 86_400_000));
    expect(await db().assignment.count()).toBe(1);
    expect((await getClubPage(host.id, id)).host!.usedBytes).toBe(0);
  });

  it('leaves the general club as it was, and lets members step out of it', async () => {
    const owner = await admin();
    await createBooks('mystery', 2);
    const general = await createMember({ genres: ['mystery'], name: 'Gen' });
    const privateOnly = await createMember({ genres: ['mystery'], name: 'Priv' });
    await db().user.update({ where: { id: privateOnly.id }, data: { inGeneralClub: false } });
    const { id } = await openClub(owner, privateOnly, 'Apart');
    await upload(privateOnly, id, 'Apart book', await book('Apart'));
    await startCycle();
    expect((await db().assignment.findMany()).map((x) => x.userId)).toEqual([general.id]);
    // A club's read does not stop the general one, and club books never reach the general club.
    expect((await getDashboard(general.id)).current!.book.title).toMatch(/^mystery/);
    await setGeneralClub(privateOnly.id, true);
    expect((await getDashboard(privateOnly.id)).current!.book.title).toMatch(/^mystery/);
    await expect(db().cycle.create({ data: { label: 'x', startsAt: new Date(), endsAt: new Date() } })).rejects.toThrow();
  });

  it('allows reading but no posting, uploading or joining while paused', async () => {
    const { owner, memberA, hostA, a } = await twoClubs();
    await ownerClubAction(owner.id, a.id, { action: 'pause', reason: 'Checking something.' });
    expect((await openReader(memberA, a.bookId)).book.title).toBe('Alpha book');
    await expect(sendMessage(memberA, a.groupId, say('hi'))).rejects.toThrow(/paused/);
    await expect(startClubUpload(hostA.id, a.id, 'x.epub', 10)).rejects.toThrow(/not active/);
    await expect(joinClub((await createMember()).id, a.code, ip())).rejects.toThrow(/paused/);
    await ownerClubAction(owner.id, a.id, { action: 'unpause' });
    await sendMessage(memberA, a.groupId, say('hi again'));
    await ownerClubAction(owner.id, a.id, { action: 'warn', reason: 'Be kind.' });
    expect((await getClubPage(hostA.id, a.id)).host!.warnings[0]!.message).toBe('Be kind.');
    await ownerClubAction(owner.id, a.id, { action: 'close' });
    await expect(listMessages(memberA, a.groupId)).rejects.toThrow(/could not be found/);
    await expect(openReader(memberA, a.bookId)).rejects.toThrow(/could not be found/);
  });

  it('pauses when the Host is banned until the owner names another, and lets a Host hand over', async () => {
    const { owner, memberA, hostA, memberB, a } = await twoClubs();
    await setSuspended(owner.id, hostA.id, true);
    expect((await club(a.id)).status).toBe('paused');
    await expect(ownerClubAction(owner.id, a.id, { action: 'unpause' })).rejects.toThrow(/new Host/);
    await expect(ownerClubAction(owner.id, a.id, { action: 'host', userId: memberB.id })).rejects.toThrow(/current member/);
    await ownerClubAction(owner.id, a.id, { action: 'host', userId: memberA.id });
    await ownerClubAction(owner.id, a.id, { action: 'unpause' });
    expect((await getClubPage(memberA.id, a.id)).isHost).toBe(true);

    await setSuspended(owner.id, hostA.id, false);
    await handOver(memberA.id, a.id, hostA.id);
    expect((await club(a.id)).hostId).toBe(hostA.id);
    await expect(handOver(memberA.id, a.id, hostA.id)).rejects.toThrow(/could not be found/);
  });
});

describe('keeping books safe', () => {
  it('hides a book after two different members report it, and blocks a removed file everywhere', async () => {
    const { owner, memberA, hostA, hostB, memberB, a, b } = await twoClubs();
    await reportBook(memberA, a.bookId, 'copied');
    await reportBook(memberA, a.bookId, 'copied again');
    expect((await openReader(memberA, a.bookId)).book.id).toBe(a.bookId);
    await reportBook(hostA, a.bookId, 'copied');
    await expect(openReader(memberA, a.bookId)).rejects.toThrow(/could not be found/);
    await expect(getBookFile(hostA, a.bookId, 'download')).rejects.toThrow(/could not be found/);
    await dismissBookReports(owner.id, a.bookId);
    expect((await openReader(memberA, a.bookId)).book.id).toBe(a.bookId);

    await expect(openForModeration(owner.id, a.bookId)).resolves.toMatchObject({ contentType: 'application/epub+zip' });
    expect(await db().auditLog.count({ where: { action: 'book.moderate_open', target: a.bookId } })).toBe(1);
    await reportBook(memberA, a.bookId, 'copied');
    // The very same bytes, not a file built the same way (zip files carry the time).
    const same = Buffer.from((await db().bookFile.findUniqueOrThrow({ where: { bookId: a.bookId } })).bytes!);
    await removeBookForViolation(owner.id, a.bookId);
    await expect(openReader(memberA, a.bookId)).rejects.toThrow(/could not be found/);
    expect((await club(a.id)).strikeAt).not.toBeNull();

    await expect(upload(hostB, b.id, 'Again', same)).rejects.toThrow(/removed by the site owner/);
    const [general] = await createBooks('poetry', 1);
    await db().book.update({ where: { id: general!.id }, data: { rightsBasis: 'own_work' } });
    await expect(attachFile(general!.id, same, 'b.epub')).rejects.toThrow(/removed by the site owner/);
    expect(await db().book.count({ where: { clubId: b.id } })).toBe(1);
    expect(memberB).toBeDefined();
  });

  it('does not let a dismissed report hide the book again', async () => {
    const { owner, memberA, hostA, a } = await twoClubs();
    await reportBook(memberA, a.bookId, 'copied');
    await reportBook(hostA, a.bookId, 'copied');
    await dismissBookReports(owner.id, a.bookId);
    await reportBook(memberA, a.bookId, 'still copied');
    await reportBook(hostA, a.bookId, 'still copied');
    expect((await openReader(memberA, a.bookId)).book.id).toBe(a.bookId);
  });

  it('brings clubs, their uploads and blocked files back from a backup', async () => {
    const { owner, memberA, a, b } = await twoClubs();
    await removeBookForViolation(owner.id, b.bookId);
    const folder = await mkdtemp(path.join(os.tmpdir(), 'gbc-clubs-'));
    const connection = { connectionString: process.env.DATABASE_URL! };
    try {
      await backup(connection, folder);
      await resetDatabase();
      await restore(connection, folder);
      expect(await db().club.count()).toBe(2);
      expect(await db().clubMember.count()).toBe(4);
      expect(await db().blockedFile.count()).toBe(1);
      expect((await openReader(memberA, a.bookId)).book.id).toBe(a.bookId);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it('refuses PDFs with scripts, programs or files inside', async () => {
    const owner = await admin();
    const host = await createMember();
    const { id } = await openClub(owner, host, 'Pdfs');
    const clean = pdf(1);
    const with_ = (extra: string) => Buffer.concat([clean, Buffer.from(`\n9 0 obj\n${extra}\nendobj\n`, 'latin1')]);
    for (const [extra, reason] of [
      ['<< /Type /Action /S /JavaScript /JS (app.alert(1)) >>', /scripts/],
      ['<< /S /J#61vaScript >>', /scripts/],
      ['<< /S /Launch /F (cmd.exe) >>', /start other programs/],
      ['<< /Type /Filespec /EF << >> /Type /EmbeddedFile >>', /files inside/],
    ] as const) {
      await expect(upload(host, id, 'Bad', with_(extra), 'b.pdf')).rejects.toThrow(reason);
    }
    const { deflateSync } = await import('node:zlib');
    const packed = deflateSync(Buffer.from('<< /S /JavaScript >>'));
    const hidden = Buffer.concat([
      clean,
      Buffer.from(`\n9 0 obj\n<< /Type /ObjStm /Filter /FlateDecode /Length ${packed.length} >>\nstream\n`), packed, Buffer.from('\nendstream\nendobj\n'),
    ]);
    await expect(upload(host, id, 'Hidden', hidden, 'b.pdf')).rejects.toThrow(/scripts/);
    await upload(host, id, 'Fine', clean, 'b.pdf');
    expect(await db().book.count({ where: { clubId: id } })).toBe(1);
    expect(await db().book.findFirstOrThrow({ where: { clubId: id } })).toMatchObject({ uploadedById: host.id });
  });

  it('stops all uploads when storage is nearly full', async () => {
    const owner = await admin();
    const [general] = await createBooks('poetry', 1);
    await db().bookFile.create({ data: { bookId: general!.id, fileType: 'txt', filename: 'x', size: 930 * 1024 * 1024, storagePath: 'books/x' } });
    await expect(startUpload(owner.id, 'a.txt', 10)).rejects.toThrow(/storage/);
    expect((await overview()).storage).toMatchObject({ warn: true, full: true });
  });
});
