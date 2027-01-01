// The site owner's searches. Each returns one page of ids and the total; the pages then fetch what
// they show. None of them reads message text. Pages call requireAdmin() before any of these.
import { db } from '../db';
import { Prisma } from '@/generated/prisma/client';
import { clampPage, PAGE_SIZE } from '@/lib/list';

const { sql, join, empty } = Prisma;

/** Part of a word, whatever the capitals and accents. */
const has = (column: Prisma.Sql, q: string) => sql`strpos(app.fold(${column}), app.fold(${q})) > 0`;
const where = (parts: Prisma.Sql[]) => (parts.length ? sql`WHERE ${join(parts, ' AND ')}` : empty);

async function paged<T = { id: string }>(select: Prisma.Sql, from: Prisma.Sql, order: Prisma.Sql, wanted: number) {
  const [count] = await db().$queryRaw<{ total: number }[]>(sql`SELECT count(*)::int AS total ${from}`);
  const total = count!.total;
  const page = clampPage(wanted, total);
  const rows = await db().$queryRaw<T[]>(sql`${select} ${from} ${order} LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`);
  return { rows, total, page };
}

/** Puts fetched rows back in the order the search gave. */
export function inOrder<T extends { id: string }>(ids: { id: string }[], rows: T[]): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map(({ id }) => byId.get(id)).filter((row) => row !== undefined);
}

export const MEMBER_STATUS = ['all', 'active', 'suspended', 'club', 'host', 'nopreferences'] as const;
export const MEMBER_SORT = ['newest', 'oldest', 'name'] as const;

export async function findMembers(q: string, status: (typeof MEMBER_STATUS)[number], sort: (typeof MEMBER_SORT)[number], page: number) {
  const parts: Prisma.Sql[] = [];
  if (q) parts.push(sql`(${has(sql`u."name"`, q)} OR ${has(sql`u."email"`, q)})`);
  if (status === 'active') parts.push(sql`u."suspendedAt" IS NULL`);
  if (status === 'suspended') parts.push(sql`u."suspendedAt" IS NOT NULL`);
  if (status === 'club') {
    parts.push(sql`EXISTS (SELECT 1 FROM app."ClubMember" m JOIN app."Club" c ON c."id" = m."clubId"
      WHERE m."userId" = u."id" AND m."status" = 'active' AND c."status" <> 'closed')`);
  }
  if (status === 'host') parts.push(sql`EXISTS (SELECT 1 FROM app."Club" c WHERE c."hostId" = u."id" AND c."status" IN ('active', 'paused'))`);
  if (status === 'nopreferences') {
    parts.push(sql`u."role" = 'member' AND NOT EXISTS
      (SELECT 1 FROM app."Preference" p WHERE p."userId" = u."id" AND p."completedAt" IS NOT NULL)`);
  }
  const order = {
    newest: sql`ORDER BY u."createdAt" DESC, u."id" DESC`,
    oldest: sql`ORDER BY u."createdAt", u."id"`,
    name: sql`ORDER BY app.fold(u."name"), u."id"`,
  }[sort];
  const found = await paged(sql`SELECT u."id"`, sql`FROM app."User" u ${where(parts)}`, order, page);
  const rows = await db().user.findMany({
    where: { id: { in: found.rows.map((r) => r.id) } },
    select: { id: true, name: true, email: true, role: true, suspendedAt: true, createdAt: true },
  });
  return { ...found, rows: inOrder(found.rows, rows) };
}

export const BOOK_SORT = ['title', 'newest', 'author'] as const;
export type BookFilter = { genreId: string; active: string; file: string; kind: string; sort: (typeof BOOK_SORT)[number] };

export async function findBooks(q: string, filter: BookFilter, page: number) {
  const parts: Prisma.Sql[] = [];
  if (q) parts.push(sql`(${has(sql`b."title"`, q)} OR ${has(sql`b."author"`, q)})`);
  if (filter.genreId) parts.push(sql`b."genreId" = ${filter.genreId}`);
  if (filter.active === 'yes') parts.push(sql`b."isActive"`);
  if (filter.active === 'no') parts.push(sql`NOT b."isActive"`);
  const file = sql`EXISTS (SELECT 1 FROM app."BookFile" f WHERE f."bookId" = b."id")`;
  if (filter.file === 'yes') parts.push(file);
  if (filter.file === 'no') parts.push(sql`NOT ${file}`);
  const general = sql`b."clubId" IS NULL`;
  const club = sql`(b."clubId" IS NOT NULL AND b."removedAt" IS NULL)`;
  parts.push(filter.kind === 'club' ? club : filter.kind === 'all' ? sql`(${general} OR ${club})` : general);
  const order = {
    title: sql`ORDER BY app.fold(b."title"), b."id"`,
    newest: sql`ORDER BY b."createdAt" DESC, b."id"`,
    author: sql`ORDER BY app.fold(b."author"), app.fold(b."title"), b."id"`,
  }[filter.sort];
  return paged(sql`SELECT b."id"`, sql`FROM app."Book" b ${where(parts)}`, order, page);
}

export const GROUP_SORT = ['newest', 'oldest', 'name'] as const;

/** General-club groups only: private clubs' groups are never listed. */
export async function findGroups(q: string, status: string, month: string, sort: (typeof GROUP_SORT)[number], page: number) {
  const parts: Prisma.Sql[] = [sql`c."clubId" IS NULL`];
  if (q) {
    parts.push(sql`(${has(sql`b."title"`, q)} OR EXISTS (SELECT 1 FROM app."Assignment" a JOIN app."User" u ON u."id" = a."userId"
      WHERE a."groupId" = g."id" AND ${has(sql`u."name"`, q)}))`);
  }
  if (status === 'active') parts.push(sql`g."archivedAt" IS NULL`);
  if (status === 'archived') parts.push(sql`g."archivedAt" IS NOT NULL`);
  if (/^\d{4}-\d{2}$/.test(month)) parts.push(sql`to_char(c."startsAt", 'YYYY-MM') = ${month}`);
  const order = {
    newest: sql`ORDER BY g."archivedAt" DESC NULLS FIRST, g."createdAt" DESC, g."id"`,
    oldest: sql`ORDER BY g."createdAt", g."id"`,
    name: sql`ORDER BY app.fold(g."name"), g."id"`,
  }[sort];
  const from = sql`FROM app."Group" g JOIN app."Cycle" c ON c."id" = g."cycleId" JOIN app."Book" b ON b."id" = g."bookId" ${where(parts)}`;
  return paged(sql`SELECT g."id"`, from, order, page);
}

export const CLUB_STATUS = ['open', 'pending', 'active', 'paused', 'closed'] as const;
export const CLUB_SORT = ['oldest', 'newest', 'name'] as const;

/** Applications come first, so that none is missed on a later page. */
export async function findClubs(q: string, status: (typeof CLUB_STATUS)[number], sort: (typeof CLUB_SORT)[number], page: number) {
  const parts: Prisma.Sql[] = [
    status === 'open' ? sql`c."status" IN ('pending', 'active', 'paused')` : sql`c."status"::text = ${status}`,
  ];
  if (q) parts.push(sql`(${has(sql`c."name"`, q)} OR ${has(sql`COALESCE(h."name", '')`, q)})`);
  const then = { oldest: sql`c."createdAt"`, newest: sql`c."createdAt" DESC`, name: sql`app.fold(c."name")` }[sort];
  const from = sql`FROM app."Club" c LEFT JOIN app."User" h ON h."id" = c."hostId" ${where(parts)}`;
  return paged(sql`SELECT c."id"`, from, sql`ORDER BY (c."status" = 'pending') DESC, ${then}, c."id"`, page);
}

const between = (column: Prisma.Sql, from: string, to: string) => {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const parts: Prisma.Sql[] = [];
  if (day.test(from) && !Number.isNaN(Date.parse(from))) parts.push(sql`${column} >= ${from}::date`);
  if (day.test(to) && !Number.isNaN(Date.parse(to))) parts.push(sql`${column} < ${to}::date + 1`);
  return parts;
};

export const REPORT_SORT = ['oldest', 'newest'] as const;

export async function findReports(
  filter: { status: string; kind: string; from: string; to: string; sort: (typeof REPORT_SORT)[number] },
  page: number,
) {
  const select = (table: 'MessageReport' | 'BookReport', kind: 'message' | 'book') => {
    const parts = [
      filter.status === 'resolved' ? sql`r."status" <> 'open'` : sql`r."status" = 'open'`,
      ...between(sql`r."createdAt"`, filter.from, filter.to),
    ];
    return sql`SELECT r."id", ${kind} AS kind, r."createdAt" FROM app.${Prisma.raw(`"${table}"`)} r ${where(parts)}`;
  };
  const sources = [
    ...(filter.kind === 'book' ? [] : [select('MessageReport', 'message')]),
    ...(filter.kind === 'message' ? [] : [select('BookReport', 'book')]),
  ];
  const order = filter.sort === 'newest' ? sql`ORDER BY x."createdAt" DESC, x."id"` : sql`ORDER BY x."createdAt", x."id"`;
  return paged<{ id: string; kind: 'message' | 'book' }>(sql`SELECT x."id", x.kind`, sql`FROM (${join(sources, ' UNION ALL ')}) x`, order, page);
}

export const AUDIT_SORT = ['newest', 'oldest'] as const;

export const auditActions = async () =>
  (await db().auditLog.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } })).map((a) => a.action);

export async function findAudit(
  filter: { person: string; action: string; from: string; to: string; sort: (typeof AUDIT_SORT)[number] },
  page: number,
) {
  const parts = between(sql`l."createdAt"`, filter.from, filter.to);
  if (filter.action) parts.push(sql`l."action" = ${filter.action}`);
  if (filter.person) {
    // Either who did it or the member it was done to.
    parts.push(sql`(${has(sql`COALESCE(actor."name", '')`, filter.person)} OR ${has(sql`COALESCE(actor."email", '')`, filter.person)}
      OR ${has(sql`COALESCE(subject."name", '')`, filter.person)} OR ${has(sql`COALESCE(subject."email", '')`, filter.person)})`);
  }
  const from = sql`FROM app."AuditLog" l LEFT JOIN app."User" actor ON actor."id" = l."adminId"
    LEFT JOIN app."User" subject ON subject."id" = l."target" ${where(parts)}`;
  const order = filter.sort === 'oldest' ? sql`ORDER BY l."createdAt", l."id"` : sql`ORDER BY l."createdAt" DESC, l."id"`;
  const found = await paged(sql`SELECT l."id"`, from, order, page);
  const entries = inOrder(
    found.rows,
    await db().auditLog.findMany({
      where: { id: { in: found.rows.map((r) => r.id) } },
      select: { id: true, action: true, target: true, reason: true, createdAt: true, admin: { select: { name: true } } },
    }),
  );
  // Names for what each entry was about.
  const targets = entries.map((e) => e.target);
  const [users, books, clubs] = await Promise.all([
    db().user.findMany({ where: { id: { in: targets } }, select: { id: true, name: true } }),
    db().book.findMany({ where: { id: { in: targets } }, select: { id: true, title: true } }),
    db().club.findMany({ where: { id: { in: targets } }, select: { id: true, name: true } }),
  ]);
  const names = new Map<string, string>([
    ...users.map((u) => [u.id, u.name] as const),
    ...books.map((b) => [b.id, b.title] as const),
    ...clubs.map((c) => [c.id, c.name] as const),
  ]);
  return {
    ...found,
    rows: entries.map((e) => ({ ...e, subject: names.get(e.target) ?? (e.action === 'settings.update' ? e.target : null) })),
  };
}
