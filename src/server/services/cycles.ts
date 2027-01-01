import { db, type Tx } from '../db';
import { AppError, conflict } from '../errors';
import { logInfo } from '../log';
import { selectBooks, selectForLateJoiner, type BookSelector, type SelectionMember } from './assignment';
import { computeEndsAt, cycleLabel } from './dates';
import { audit } from './audit';
import { availability } from './reading';
import { realtime } from '../adapters/realtime';

const LOCK_KEY = 74_231;

/**
 * Serialises everything that creates or ends assignments. The lock is transaction scoped, so it
 * also works through Supabase's transaction pooler, and a failure rolls everything back.
 */
export function withCycleLock<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return db().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_KEY}::bigint)`;
      return work(tx as unknown as Tx);
    },
    { maxWait: 30_000, timeout: 60_000 },
  );
}

export async function getSettings(tx: Tx = db()) {
  return tx.appSetting.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
}

const eligibleWhere = {
  suspendedAt: null,
  inGeneralClub: true,
  preference: { is: { completedAt: { not: null }, genres: { some: {} } } },
} as const;

async function loadMembers(tx: Tx, userId?: string): Promise<SelectionMember[]> {
  const users = await tx.user.findMany({
    where: { ...eligibleWhere, ...(userId ? { id: userId } : {}) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      preference: { select: { genres: { select: { id: true } } } },
      assignments: { select: { bookId: true, cycle: { select: { startsAt: true } } } },
    },
  });
  return users.map((user) => {
    const history = new Map<string, number>();
    for (const a of user.assignments) {
      history.set(a.bookId, Math.max(history.get(a.bookId) ?? 0, a.cycle.startsAt.getTime()));
    }
    return { id: user.id, genreIds: user.preference!.genres.map((g) => g.id), history };
  });
}

const loadBooks = async (tx: Tx) => {
  const books = await tx.book.findMany({
    // The general club reads only from the general library.
    where: { isActive: true, clubId: null, hiddenAt: null },
    orderBy: [{ createdAt: 'asc' }, { title: 'asc' }],
    select: { id: true, genreId: true, title: true, readInApp: true, allowDownload: true, rightsBasis: true, file: { select: { fileType: true } } },
  });
  return books.map(({ id, genreId, title, ...book }) => ({ id, genreId, title, readable: availability(book).canRead }));
};

const noBooks = () =>
  new AppError(409, 'There are no active books. Add or activate a book before starting a read.', 'no_books');

async function plan(tx: Tx, selector: BookSelector) {
  const [members, books, settings] = [await loadMembers(tx), await loadBooks(tx), await getSettings(tx)];
  if (!books.length) throw noBooks();
  return { ...selector(members, books, settings.maxGroupSize), books, members };
}

const groupName = (title: string, index: number) => (index === 0 ? title : `${title} (group ${index + 1})`);

async function createCycle(tx: Tx, now: Date, selector: BookSelector) {
  const { groups, repeats, books } = await plan(tx, selector);
  const endsAt = computeEndsAt(now);
  const cycle = await tx.cycle.create({ data: { label: cycleLabel(endsAt), startsAt: now, endsAt } });
  const titles = new Map(books.map((b) => [b.id, b.title]));
  const seen = new Map<string, number>();
  for (const group of groups) {
    const index = seen.get(group.bookId) ?? 0;
    seen.set(group.bookId, index + 1);
    const created = await tx.group.create({
      data: { cycleId: cycle.id, bookId: group.bookId, name: groupName(titles.get(group.bookId) ?? 'Group', index) },
    });
    await tx.assignment.createMany({
      data: group.memberIds.map((userId) => ({ userId, cycleId: cycle.id, bookId: group.bookId, groupId: created.id })),
    });
  }
  for (const repeat of repeats) {
    logInfo(`Cycle ${cycle.id}: member ${repeat.memberId} had read every book and repeats ${repeat.bookId}.`);
  }
  return cycle;
}

async function archiveCycle(tx: Tx, cycleId: string, now: Date) {
  await tx.cycle.update({ where: { id: cycleId }, data: { status: 'archived' } });
  // Updating the group rows waits for any message still being written to them.
  await tx.group.updateMany({ where: { cycleId }, data: { archivedAt: now } });
}

// The general club's cycle. Private clubs' reads are handled in club-reads.ts.
const activeCycle = (tx: Tx) => tx.cycle.findFirst({ where: { status: 'active', clubId: null } });

export async function previewCycle(selector: BookSelector = selectBooks) {
  return withCycleLock(async (tx) => {
    const { groups, repeats, books, members } = await plan(tx, selector);
    const users = await tx.user.findMany({
      where: { id: { in: members.map((m) => m.id) } },
      select: { id: true, name: true },
    });
    const names = new Map(users.map((u) => [u.id, u.name]));
    const titles = new Map(books.map((b) => [b.id, b.title]));
    return {
      memberCount: members.length,
      groups: groups.map((g) => ({ title: titles.get(g.bookId)!, members: g.memberIds.map((id) => names.get(id)!) })),
      repeats: repeats.map((r) => ({ member: names.get(r.memberId)!, title: titles.get(r.bookId)! })),
    };
  });
}

export async function startCycle(options: { adminId?: string; now?: Date; selector?: BookSelector } = {}) {
  const cycle = await withCycleLock(async (tx) => {
    if (await activeCycle(tx)) throw conflict('A read is already running.');
    const created = await createCycle(tx, options.now ?? new Date(), options.selector ?? selectBooks);
    if (options.adminId) await audit(options.adminId, 'cycle.start', created.id, tx);
    return created;
  });
  rememberEnd(cycle.endsAt);
  return cycle;
}

/** Ends the active cycle and, if automatic cycles are on, starts the next one. */
export async function endCycle(options: { adminId?: string; now?: Date; cycleId?: string } = {}) {
  const now = options.now ?? new Date();
  const result = await withCycleLock(async (tx) => {
    const current = await activeCycle(tx);
    if (!current || (options.cycleId && current.id !== options.cycleId)) throw conflict('That read has already ended.');
    await archiveCycle(tx, current.id, now);
    let next = null;
    if ((await getSettings(tx)).automaticCycles && (await loadBooks(tx)).length) {
      next = await createCycle(tx, now, selectBooks);
    }
    if (options.adminId) await audit(options.adminId, 'cycle.end', current.id, tx);
    const closed = await tx.group.findMany({ where: { cycleId: current.id }, select: { id: true } });
    return { ended: current.id, next, closed };
  });
  rememberEnd(result.next?.endsAt ?? null);
  // Open chats switch to read-only without a reload.
  await Promise.all(result.closed.map((group) => realtime().publish(group.id, { type: 'group.archived' })));
  return result;
}

const cache = globalThis as unknown as { gbcCycleEnd?: { endsAt: number; checkedAt: number } };
const rememberEnd = (endsAt: Date | null) => {
  cache.gbcCycleEnd = endsAt ? { endsAt: endsAt.getTime(), checkedAt: Date.now() } : undefined;
};

/**
 * Brings the cycle up to date after the server has been asleep. Safe to call at any time and from
 * several places at once: only an overdue cycle is changed, and only once.
 */
export async function ensureCycleIsCurrent(now = new Date()): Promise<'unchanged' | 'rolled-over'> {
  // A short-lived cache of the end time saves a query on busy pages.
  const known = cache.gbcCycleEnd;
  if (known && now.getTime() < known.endsAt && Date.now() - known.checkedAt < 60_000) return 'unchanged';

  const current = await db().cycle.findFirst({ where: { status: 'active', clubId: null }, select: { id: true, endsAt: true } });
  if (!current || current.endsAt > now) {
    rememberEnd(current?.endsAt ?? null);
    return 'unchanged';
  }
  try {
    // A long gap produces one new cycle starting now, not one for every month missed.
    await endCycle({ now, cycleId: current.id });
    return 'rolled-over';
  } catch (error) {
    if (error instanceof AppError && error.code === 'conflict') return 'unchanged';
    throw error;
  }
}

/** Gives an eligible member a book in the running cycle, unless they already have one. */
export async function assignLateJoiner(tx: Tx, userId: string): Promise<void> {
  const cycle = await activeCycle(tx);
  if (!cycle) return;
  const existing = await tx.assignment.findUnique({ where: { userId_cycleId: { userId, cycleId: cycle.id } } });
  if (existing) return;
  const [member] = await loadMembers(tx, userId);
  if (!member) return;
  const books = await loadBooks(tx);
  const groups = await tx.group.findMany({
    where: { cycleId: cycle.id, archivedAt: null },
    select: { id: true, bookId: true, _count: { select: { assignments: true } } },
  });
  const choice = selectForLateJoiner(
    member,
    books,
    groups.map((g) => ({ id: g.id, bookId: g.bookId, size: g._count.assignments })),
    (await getSettings(tx)).maxGroupSize,
  );
  if (!choice) return;
  let groupId: string;
  let bookId: string;
  if ('groupId' in choice) ({ groupId, bookId } = choice);
  else {
    bookId = choice.newGroupForBookId;
    const title = books.find((b) => b.id === bookId)!.title;
    const index = groups.filter((g) => g.bookId === bookId).length;
    groupId = (await tx.group.create({ data: { cycleId: cycle.id, bookId, name: groupName(title, index) } })).id;
    if (choice.repeat) logInfo(`Cycle ${cycle.id}: member ${userId} had read every book and repeats ${bookId}.`);
  }
  await tx.assignment.create({ data: { userId, cycleId: cycle.id, bookId, groupId } });
}
