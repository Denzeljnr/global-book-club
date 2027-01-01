import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { db, disconnectDb } from '@/server/db';
import { startCycle } from '@/server/services/cycles';
import { sendMessage, sendSchema, reportMessage } from '@/server/services/chat';
import { createClub, ownerClubAction } from '@/server/services/clubs';
import { dismissReport, listReports, setSuspended, waitingCounts, adminResetLink } from '@/server/services/admin';
import { getClubPage } from '@/server/services/club-view';
import { findAudit, findBooks, findClubs, findGroups, findMembers, findReports } from '@/server/services/search';
import { matches, slicePage } from '@/lib/list';
import { createBooks, createMember, genreIds, resetDatabase } from '../helpers';

beforeEach(resetDatabase);
afterAll(disconnectDb);

const names = async (ids: { id: string }[]) =>
  (await db().user.findMany({ where: { id: { in: ids.map((r) => r.id) } } })).map((u) => u.name).sort();

describe('finding members', () => {
  it('matches part of a word whatever the capitals and accents, and filters', async () => {
    const admin = await createMember({ role: 'admin', name: 'Owner' });
    const zoe = await createMember({ name: 'Zoë Ångström' });
    const soren = await createMember({ name: 'Søren', genres: ['mystery'] });
    await createMember({ name: 'Percy 100%' });
    for (const q of ['zoe', 'ANGSTR', 'ë å']) {
      expect(await names((await findMembers(q, 'all', 'newest', 1)).rows)).toEqual(['Zoë Ångström']);
    }
    expect((await findMembers('soren', 'all', 'newest', 1)).total).toBe(1);
    // Characters with a meaning in SQL patterns are just characters.
    expect((await findMembers('%', 'all', 'newest', 1)).total).toBe(1);
    expect((await findMembers('_', 'all', 'newest', 1)).total).toBe(0);
    expect((await findMembers(soren.email.toUpperCase(), 'all', 'newest', 1)).total).toBe(1);

    await setSuspended(admin.id, zoe.id, true);
    expect(await names((await findMembers('', 'suspended', 'name', 1)).rows)).toEqual(['Zoë Ångström']);
    expect((await findMembers('', 'active', 'name', 1)).total).toBe(3);
    expect(await names((await findMembers('', 'nopreferences', 'name', 1)).rows)).toEqual(['Percy 100%', 'Zoë Ångström']);
    const { id } = await createClub(soren.id, { name: 'Northern', description: 'Books from the north.' });
    await ownerClubAction(admin.id, id, { action: 'approve' });
    for (const filter of ['host', 'club'] as const) {
      expect(await names((await findMembers('', filter, 'name', 1)).rows)).toEqual(['Søren']);
    }
    expect((await findMembers('', 'all', 'name', 1)).rows.map((m) => m.name)).toEqual(['Owner', 'Percy 100%', 'Søren', 'Zoë Ångström']);
    expect((await findMembers('', 'all', 'oldest', 1)).rows[0]!.name).toBe('Owner');
  });

  it('pages 5,000 members twenty at a time, quickly', async () => {
    await db().user.createMany({
      data: Array.from({ length: 5000 }, (_, i) => ({
        name: i % 1000 === 7 ? `Renée Number ${i}` : `Reader ${String(i).padStart(4, '0')}`,
        email: `reader${i}@example.test`,
        passwordHash: 'unused',
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)),
      })),
    });
    const started = Date.now();
    const first = await findMembers('', 'all', 'newest', 1);
    const searched = await findMembers('renee', 'nopreferences', 'name', 1);
    const last = await findMembers('', 'all', 'name', 9999);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(first).toMatchObject({ total: 5000, page: 1 });
    expect(first.rows).toHaveLength(20);
    expect(first.rows[0]!.email).toBe('reader4999@example.test');
    expect(searched.total).toBe(5);
    expect(last).toMatchObject({ page: 250, total: 5000 });
  });
});

describe('the other admin lists', () => {
  it('finds books, groups, clubs and audit entries, and never message text', async () => {
    const admin = await createMember({ role: 'admin', name: 'Owner' });
    const [mystery] = await createBooks('mystery', 1, 'Café Noir');
    await createBooks('poetry', 2, 'Verses');
    const reader = await createMember({ genres: ['mystery'], name: 'Amélie' });
    await startCycle();
    const group = await db().group.findFirstOrThrow({ where: { bookId: mystery!.id } });
    await sendMessage(reader, group.id, sendSchema.parse({ content: 'zebrafish is my secret word', clientId: randomUUID() }));

    const all = { genreId: '', active: '', file: '', kind: 'general', sort: 'title' as const };
    expect((await findBooks('cafe', all, 1)).total).toBe(1);
    expect((await findBooks('writer', all, 1)).total).toBe(3);
    expect((await findBooks('', { ...all, genreId: (await genreIds('poetry'))[0]! }, 1)).total).toBe(2);
    expect((await findBooks('', { ...all, file: 'yes' }, 1)).total).toBe(0);
    expect((await findBooks('', { ...all, kind: 'club' }, 1)).total).toBe(0);

    const month = new Date().toISOString().slice(0, 7);
    expect((await findGroups('amelie', 'active', month, 'newest', 1)).total).toBe(1);
    expect((await findGroups('noir', '', '', 'name', 1)).total).toBe(1);
    expect((await findGroups('', 'archived', '', 'newest', 1)).total).toBe(0);
    expect((await findGroups('', '', '1999-01', 'newest', 1)).total).toBe(0);
    for (const found of [await findGroups('zebrafish', '', '', 'newest', 1), await findMembers('zebrafish', 'all', 'newest', 1), await findBooks('zebrafish', all, 1), await findClubs('zebrafish', 'open', 'oldest', 1)]) {
      expect(found.total).toBe(0);
    }

    const host = await createMember({ name: 'Håkon' });
    await createClub(host.id, { name: 'Fjord Readers', description: 'Cold books, warm talk.' });
    expect((await findClubs('hakon', 'open', 'oldest', 1)).total).toBe(1);
    expect((await findClubs('fjord', 'pending', 'name', 1)).total).toBe(1);
    expect((await findClubs('fjord', 'closed', 'name', 1)).total).toBe(0);
    expect(await waitingCounts()).toEqual({ clubs: 1, reports: 0 });

    await adminResetLink(admin.id, reader.id, 'Asked for help');
    const everything = { person: '', action: '', from: '', to: '', sort: 'newest' as const };
    const found = await findAudit({ ...everything, person: 'amelie', action: 'member.reset_link', from: new Date().toISOString().slice(0, 10) }, 1);
    expect(found.rows).toMatchObject([{ subject: 'Amélie', reason: 'Asked for help', admin: { name: 'Owner' } }]);
    expect((await findAudit({ ...everything, person: 'nobody' }, 1)).total).toBe(0);
    expect((await findAudit({ ...everything, to: '2000-01-01' }, 1)).total).toBe(0);
  });

  it('filters reports, and does not show a private message again once its report is settled', async () => {
    const admin = await createMember({ role: 'admin', name: 'Owner' });
    const host = await createMember({ name: 'Host' });
    const member = await createMember({ name: 'Member' });
    const [book] = await createBooks('mystery', 1);
    const { id } = await createClub(host.id, { name: 'Quiet', description: 'A quiet private club.' });
    await ownerClubAction(admin.id, id, { action: 'approve' });
    await db().clubMember.create({ data: { clubId: id, userId: member.id } });
    const cycle = await db().cycle.create({ data: { clubId: id, label: 'Quiet', startsAt: new Date(), endsAt: new Date(Date.now() + 86_400_000) } });
    const group = await db().group.create({ data: { cycleId: cycle.id, bookId: book!.id, name: 'Quiet' } });
    await db().assignment.create({ data: { userId: member.id, cycleId: cycle.id, bookId: book!.id, groupId: group.id } });
    const message = await sendMessage(member, group.id, sendSchema.parse({ content: 'private zebrafish', clientId: randomUUID() }));
    await reportMessage(host, message.id, 'rude');

    const open = { status: 'open', kind: '', from: '', to: '', sort: 'oldest' as const };
    const found = await findReports(open, 1);
    expect(found.total).toBe(1);
    expect((await findReports({ ...open, kind: 'book' }, 1)).total).toBe(0);
    expect((await findReports({ ...open, to: '2000-01-01' }, 1)).total).toBe(0);
    await dismissReport(admin.id, found.rows[0]!.id);
    const resolved = await findReports({ ...open, status: 'resolved' }, 1);
    expect(resolved.total).toBe(1);
    const [report] = await listReports(resolved.rows.map((r) => r.id));
    expect(report!.message).toMatchObject({ content: '', club: 'Quiet', group: null });
    // A private club's group never appears among the admin's groups.
    expect((await findGroups('', '', '', 'newest', 1)).total).toBe(0);
  });
});

describe('a Host’s lists', () => {
  it('holds only their own club, and another club is not there to search', async () => {
    const admin = await createMember({ role: 'admin' });
    const make = async (name: string) => {
      const host = await createMember({ name: `${name} host` });
      const { id } = await createClub(host.id, { name, description: `All about ${name}.` });
      await ownerClubAction(admin.id, id, { action: 'approve' });
      return { host, id };
    };
    const a = await make('Alpha');
    const b = await make('Beta');
    const page = await getClubPage(b.host.id, b.id);
    expect(page.members.filter((m) => matches('alpha', m.name))).toEqual([]);
    expect(page.members.filter((m) => matches('host', m.name)).map((m) => m.name)).toEqual(['Beta host']);
    await expect(getClubPage(b.host.id, a.id)).rejects.toThrow(/could not be found/);
  });

  it('searches and pages a small list', () => {
    expect(matches('resume', 'Résumé of Ideas')).toBe(true);
    expect(matches('xyz', 'Résumé', 'Author')).toBe(false);
    expect(slicePage(Array.from({ length: 45 }, (_, i) => i), 99)).toMatchObject({ page: 3, total: 45, rows: [40, 41, 42, 43, 44] });
  });
});
