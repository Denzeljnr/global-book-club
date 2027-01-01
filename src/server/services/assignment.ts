/**
 * Who reads what. Pure functions with no database access, so a different selection method (for
 * example AI recommendations) can be swapped in through the `BookSelector` type.
 */
export type SelectionMember = {
  id: string;
  genreIds: string[];
  /** bookId -> when it was last assigned to this member (milliseconds). */
  history: Map<string, number>;
};
export type SelectionBook = { id: string; genreId: string; readable?: boolean };
export type SelectedGroup = { bookId: string; memberIds: string[] };
export type Selection = { groups: SelectedGroup[]; repeats: { memberId: string; bookId: string }[] };
export type BookSelector = (members: SelectionMember[], books: SelectionBook[], maxGroupSize: number) => Selection;

const HEALTHY = 3;

type Bucket = { book: SelectionBook; members: SelectionMember[] };

const unread = (member: SelectionMember, book: SelectionBook) => !member.history.has(book.id);
const wants = (member: SelectionMember, book: SelectionBook) => member.genreIds.includes(book.genreId) && unread(member, book);

/** Books that open in the app come first, so that they win wherever the choices are otherwise equal. */
const readableFirst = (books: SelectionBook[]) => [...books].sort((a, b) => Number(!!b.readable) - Number(!!a.readable));

/** The book most of these members can read; ties go to the earlier book. */
function mostReadable(books: SelectionBook[], members: SelectionMember[], can: typeof wants) {
  let best: { book: SelectionBook; takers: SelectionMember[] } | null = null;
  for (const book of books) {
    const takers = members.filter((member) => can(member, book));
    if (takers.length && (!best || takers.length > best.takers.length)) best = { book, takers };
  }
  return best;
}

export const selectBooks: BookSelector = (members, unordered, maxGroupSize) => {
  const books = readableFirst(unordered);
  const buckets: Bucket[] = [];
  const repeats: Selection['repeats'] = [];
  const bucketFor = (book: SelectionBook) => {
    let bucket = buckets.find((b) => b.book.id === book.id);
    if (!bucket) buckets.push((bucket = { book, members: [] }));
    return bucket;
  };

  // 1. Pool members by genre, fewest choices first, joining the genre that is already largest.
  const options = new Map(
    members.map((m) => [m.id, m.genreIds.filter((g) => books.some((b) => b.genreId === g && unread(m, b)))]),
  );
  const popularity = new Map<string, number>();
  for (const list of options.values()) for (const g of list) popularity.set(g, (popularity.get(g) ?? 0) + 1);
  const pools = new Map<string, SelectionMember[]>();
  const leftovers: SelectionMember[] = [];
  for (const member of [...members].sort((a, b) => options.get(a.id)!.length - options.get(b.id)!.length)) {
    const [genre] = [...options.get(member.id)!].sort(
      (a, b) => (pools.get(b)?.length ?? 0) - (pools.get(a)?.length ?? 0) || popularity.get(b)! - popularity.get(a)!,
    );
    if (genre) pools.set(genre, [...(pools.get(genre) ?? []), member]);
    else leftovers.push(member);
  }

  // 2. One book per pool, unread by as many of its members as possible.
  for (const [genreId, pool] of [...pools].sort((a, b) => b[1].length - a[1].length)) {
    const best = mostReadable(books.filter((b) => b.genreId === genreId), pool, wants)!;
    bucketFor(best.book).members.push(...best.takers);
    leftovers.push(...pool.filter((m) => !best.takers.includes(m)));
  }

  // 3. Those who have read their pool's book go elsewhere: an existing group, then another book in
  //    their genres, then any unread book, then the one they read longest ago.
  let waiting = leftovers;
  const joinExisting = (can: typeof wants) => {
    waiting = waiting.filter((member) => {
      const target = buckets
        .filter((b) => can(member, b.book))
        .sort((a, b) => b.members.length - a.members.length || Number(!!b.book.readable) - Number(!!a.book.readable))[0];
      target?.members.push(member);
      return !target;
    });
  };
  const openNew = (can: typeof wants) => {
    for (let best = mostReadable(books, waiting, can); best; best = mostReadable(books, waiting, can)) {
      bucketFor(best.book).members.push(...best.takers);
      const taken = new Set(best.takers);
      waiting = waiting.filter((m) => !taken.has(m));
    }
  };
  joinExisting(wants);
  openNew(wants);
  joinExisting(unread);
  openNew(unread);
  for (const member of waiting) {
    const oldest = [...books].sort((a, b) => (member.history.get(a.id) ?? 0) - (member.history.get(b.id) ?? 0))[0]!;
    bucketFor(oldest).members.push(member);
    repeats.push({ memberId: member.id, bookId: oldest.id });
  }

  // 4. Move people out of small groups into another genre they chose, if that makes a better group.
  //    Each move goes to a group at least as large, so the process always ends.
  for (let moved = true; moved; ) {
    moved = false;
    for (const source of [...buckets].sort((a, b) => a.members.length - b.members.length)) {
      if (!source.members.length || source.members.length >= HEALTHY) continue;
      for (const member of [...source.members]) {
        const target = buckets
          .filter((b) => b !== source && b.members.length >= source.members.length && wants(member, b.book))
          .sort((a, b) => b.members.length - a.members.length || Number(!!b.book.readable) - Number(!!a.book.readable))[0];
        if (!target) continue;
        source.members.splice(source.members.indexOf(member), 1);
        target.members.push(member);
        moved = true;
      }
    }
  }

  // 5. Split into balanced groups no larger than the maximum.
  const groups: SelectedGroup[] = [];
  for (const { book, members: readers } of buckets) {
    if (!readers.length) continue;
    const count = Math.ceil(readers.length / maxGroupSize);
    for (let i = 0; i < count; i++) {
      groups.push({ bookId: book.id, memberIds: readers.filter((_, n) => n % count === i).map((m) => m.id) });
    }
  }
  return { groups, repeats };
};

export type OpenGroup = { id: string; bookId: string; size: number };

/** Where a member who arrives during a cycle goes: an existing group with space, or a new one. */
export function selectForLateJoiner(
  member: SelectionMember,
  unordered: SelectionBook[],
  openGroups: OpenGroup[],
  maxGroupSize: number,
): { groupId: string; bookId: string } | { newGroupForBookId: string; repeat: boolean } | null {
  if (!unordered.length) return null;
  const books = readableFirst(unordered);
  const byId = new Map(books.map((b) => [b.id, b]));
  const fits = (g: OpenGroup) => g.size < maxGroupSize && byId.has(g.bookId) && wants(member, byId.get(g.bookId)!);
  // Fill groups that are still too small first, then the smallest.
  const group = openGroups
    .filter(fits)
    .sort(
      (a, b) =>
        Number(a.size >= HEALTHY) - Number(b.size >= HEALTHY) ||
        a.size - b.size ||
        Number(!!byId.get(b.bookId)!.readable) - Number(!!byId.get(a.bookId)!.readable),
    )[0];
  if (group) return { groupId: group.id, bookId: group.bookId };

  const inUse = new Set(openGroups.map((g) => g.bookId));
  const preferUsed = (list: SelectionBook[]) => list.find((b) => inUse.has(b.id)) ?? list[0];
  const fresh = preferUsed(books.filter((b) => wants(member, b))) ?? preferUsed(books.filter((b) => unread(member, b)));
  if (fresh) return { newGroupForBookId: fresh.id, repeat: false };
  const oldest = [...books].sort((a, b) => (member.history.get(a.id) ?? 0) - (member.history.get(b.id) ?? 0))[0]!;
  return { newGroupForBookId: oldest.id, repeat: true };
}
