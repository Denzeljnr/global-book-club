import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { endCycle, ensureCycleIsCurrent, previewCycle, startCycle } from '@/server/services/cycles';
import { ensureAssigned, savePreferences } from '@/server/services/onboarding';
import { getDashboard } from '@/server/services/dashboard';
import { rateBook } from '@/server/services/ratings';
import { selectBooks } from '@/server/services/assignment';
import { POST as tick } from '@/app/api/internal/cycle-tick/route';
import { createBooks, createMember, createMembers, genreIds, request, resetDatabase } from '../helpers';

beforeEach(resetDatabase);
afterAll(disconnectDb);

const join = async (userId: string, genre = 'mystery') =>
  savePreferences(userId, { genreIds: await genreIds(genre), readingFrequency: 'casual', format: 'digital' });

async function assertConsistent() {
  const duplicates = await db().$queryRaw<unknown[]>`
    SELECT "userId" FROM app."Assignment" GROUP BY "userId", "cycleId" HAVING count(*) > 1`;
  expect(duplicates).toEqual([]);
  expect(await db().cycle.count({ where: { status: 'active' } })).toBeLessThanOrEqual(1);
}

describe.each([
  [0, []],
  [1, [1]],
  [2, [2]],
  [20, [20]],
  [21, [11, 10]],
  [200, Array(10).fill(20)],
])('starting a read with %i members', (count, expected) => {
  it('gives everyone exactly one book in balanced groups', async () => {
    await createBooks('mystery', 3);
    await createMembers(count, ['mystery']);
    await startCycle();
    const groups = await db().group.findMany({ select: { _count: { select: { assignments: true } } } });
    expect(groups.map((g) => g._count.assignments).sort((a, b) => b - a)).toEqual(expected);
    expect(await db().assignment.count()).toBe(count);
    await assertConsistent();
  });
});

describe('eligibility', () => {
  it('excludes suspended members, unfinished sign-ups and admins without preferences', async () => {
    await createBooks('mystery', 1);
    const active = await createMember({ genres: ['mystery'] });
    const suspended = await createMember({ genres: ['mystery'] });
    await db().user.update({ where: { id: suspended.id }, data: { suspendedAt: new Date() } });
    await createMember();
    await createMember({ role: 'admin' });
    const reading = await createMember({ role: 'admin', genres: ['mystery'] });
    await startCycle();
    const assigned = (await db().assignment.findMany()).map((a) => a.userId).sort();
    expect(assigned).toEqual([active.id, reading.id].sort());
  });

  it('uses another genre, then the oldest book, when nothing unread is left', async () => {
    const [mystery] = await createBooks('mystery', 1);
    const [poetry] = await createBooks('poetry', 1);
    const member = await createMember({ genres: ['mystery'] });
    await startCycle({ now: new Date('2027-01-05Z') });
    await endCycle({ now: new Date('2027-02-01T00:05:00Z') });
    await endCycle({ now: new Date('2027-03-01T00:05:00Z') });
    const history = await db().assignment.findMany({ where: { userId: member.id }, orderBy: { cycle: { startsAt: 'asc' } } });
    expect(history.map((a) => a.bookId)).toEqual([mystery!.id, poetry!.id, mystery!.id]);
  });

  it('stops with a clear message and changes nothing when there are no active books', async () => {
    await createMember({ genres: ['mystery'] });
    await expect(startCycle()).rejects.toThrow(/no active books/i);
    await expect(previewCycle()).rejects.toThrow(/no active books/i);
    expect(await db().cycle.count()).toBe(0);
  });

  it('previews without writing anything', async () => {
    await createBooks('mystery', 2);
    await createMember({ genres: ['mystery'], name: 'Iris' });
    expect(await previewCycle()).toMatchObject({ memberCount: 1, groups: [{ members: ['Iris'] }] });
    expect(await db().cycle.count()).toBe(0);
    expect(await db().group.count()).toBe(0);
  });
});

describe('safety', () => {
  it('two starts at the same moment create one cycle', async () => {
    await createBooks('mystery', 2);
    await createMembers(5, ['mystery']);
    const results = await Promise.allSettled([startCycle(), startCycle(), startCycle()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db().assignment.count()).toBe(5);
    await assertConsistent();
  });

  it.each([1, 2, 3, 4, 5, 6])('a sign-up during a start gets exactly one assignment (run %i)', async (run) => {
    await createBooks('mystery', 2);
    await createMembers(3, ['mystery']);
    const late = await createMember();
    const actions = [() => startCycle(), () => join(late.id)];
    if (run % 2) actions.reverse();
    await Promise.all(actions.map((action) => action()));
    expect(await db().assignment.count({ where: { userId: late.id } })).toBe(1);
    await assertConsistent();
  });

  it('places late joiners in a matching group, or creates one', async () => {
    await createBooks('mystery', 2);
    await createBooks('poetry', 1);
    await createMembers(2, ['mystery']);
    await startCycle();
    const same = await createMember();
    await join(same.id);
    expect(await db().group.count()).toBe(1);
    const different = await createMember();
    await join(different.id, 'poetry');
    expect(await db().group.count()).toBe(2);
    await join(different.id, 'mystery');
    await ensureAssigned(different.id);
    expect(await db().assignment.count({ where: { userId: different.id } })).toBe(1);
  });

  it('respects the group size limit for late joiners', async () => {
    await createBooks('mystery', 1);
    await createMembers(3, ['mystery']);
    await db().appSetting.upsert({ where: { id: 1 }, create: { id: 1, maxGroupSize: 3 }, update: { maxGroupSize: 3 } });
    await startCycle();
    const late = await createMember();
    await join(late.id);
    expect(await db().group.count()).toBe(2);
  });

  it('leaves the database unchanged when a start or an end fails', async () => {
    await createBooks('mystery', 1);
    await createMembers(4, ['mystery']);
    await expect(
      startCycle({
        selector: (members) => ({
          groups: [{ bookId: '00000000-0000-0000-0000-000000000000', memberIds: members.map((m) => m.id) }],
          repeats: [],
        }),
      }),
    ).rejects.toThrow();
    expect([await db().cycle.count(), await db().group.count(), await db().assignment.count()]).toEqual([0, 0, 0]);

    const cycle = await startCycle({ selector: selectBooks });
    await db().$executeRawUnsafe(`CREATE FUNCTION fail_new_group() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$`);
    await db().$executeRawUnsafe(`CREATE TRIGGER fail_new_group BEFORE INSERT ON app."Group" FOR EACH ROW EXECUTE FUNCTION fail_new_group()`);
    try {
      await expect(endCycle()).rejects.toThrow();
      expect(await db().cycle.findUniqueOrThrow({ where: { id: cycle.id } })).toMatchObject({ status: 'active' });
      expect(await db().group.count({ where: { archivedAt: null } })).toBe(1);
    } finally {
      await db().$executeRawUnsafe(`DROP TRIGGER fail_new_group ON app."Group"`);
      await db().$executeRawUnsafe(`DROP FUNCTION fail_new_group`);
    }
  });

  it('the database refuses a second active cycle', async () => {
    const data = { label: 'x', startsAt: new Date(), endsAt: new Date(), status: 'active' as const };
    await db().cycle.create({ data });
    await expect(db().cycle.create({ data })).rejects.toThrow();
  });
});

describe('ending and catching up', () => {
  it('archives groups, moves the book to history and starts the next read', async () => {
    await createBooks('mystery', 2);
    const member = await createMember({ genres: ['mystery'] });
    await startCycle({ now: new Date('2027-01-05Z') });
    const first = await getDashboard(member.id);
    await expect(rateBook(member.id, first.current!.book.id, 4)).rejects.toThrow();
    await endCycle();
    const after = await getDashboard(member.id);
    expect(after.history.map((h) => h.book.id)).toEqual([first.current!.book.id]);
    expect(after.current!.book.id).not.toBe(first.current!.book.id);
    await rateBook(member.id, first.current!.book.id, 4);
    await rateBook(member.id, first.current!.book.id, 5);
    expect((await getDashboard(member.id)).history[0]!.stars).toBe(5);
    expect(await db().group.count({ where: { archivedAt: { not: null } } })).toBe(1);
  });

  it('does not start another read when automatic cycles are off', async () => {
    await createBooks('mystery', 1);
    await createMember({ genres: ['mystery'] });
    await db().appSetting.upsert({ where: { id: 1 }, create: { id: 1, automaticCycles: false }, update: {} });
    await startCycle();
    await endCycle();
    expect(await db().cycle.count({ where: { status: 'active' } })).toBe(0);
  });

  it('rolls over once after a missed month, however many callers ask', async () => {
    await createBooks('mystery', 3);
    await createMember({ genres: ['mystery'] });
    await startCycle({ now: new Date('2027-01-05Z') });
    const now = new Date('2027-04-10T00:00:00Z');
    expect(await ensureCycleIsCurrent(new Date('2027-01-20Z'))).toBe('unchanged');
    const results = await Promise.all([ensureCycleIsCurrent(now), ensureCycleIsCurrent(now), ensureCycleIsCurrent(now)]);
    expect(results.filter((r) => r === 'rolled-over')).toHaveLength(1);
    expect(await db().cycle.count()).toBe(2);
    expect((await db().cycle.findFirstOrThrow({ where: { status: 'active' } })).endsAt.toISOString()).toBe('2027-05-01T00:05:00.000Z');
    await assertConsistent();
  });

  it('the scheduler endpoint needs the secret', async () => {
    const call = (authorization?: string) => {
      const req = request('POST', '/api/internal/cycle-tick', { origin: null });
      if (authorization) req.headers.set('authorization', authorization);
      return tick(req);
    };
    expect((await call()).status).toBe(401);
    expect((await call('Bearer wrong')).status).toBe(401);
    expect((await call('Bearer test-only-cron-secret')).status).toBe(200);
  });
});
