/** Colours that keep white text readable (at least 4.5:1). */
export const CLUB_COLOURS = [
  ['#1f4d3a', 'Forest'],
  ['#6b4430', 'Walnut'],
  ['#7a1f2b', 'Claret'],
  ['#243b63', 'Midnight blue'],
  ['#5a3d6b', 'Plum'],
  ['#7a4f0c', 'Ochre'],
  ['#25565b', 'Deep teal'],
  ['#4a4a2a', 'Olive'],
] as const;

export const CLUB_EMBLEMS = ['leaf', 'owl', 'key', 'lamp', 'moon', 'quill', 'compass', 'acorn'] as const;

export const DEFAULT_LIMITS = { members: 50, storageMb: 50 };
export const STARTER_LIMITS = { members: 15, books: 3 };
const PROBATION_DAYS = 30;

export function limitsFor(
  club: {
    autoApproved: boolean; approvedAt: Date | null; strikeAt: Date | null;
    memberLimit: number | null; bookLimit: number | null; storageLimitMb: number | null;
  },
  now = new Date(),
) {
  // An automatically approved club starts small until it has run cleanly for a month.
  const starting =
    club.autoApproved &&
    (club.strikeAt !== null || !club.approvedAt || now.getTime() - club.approvedAt.getTime() < PROBATION_DAYS * 86_400_000);
  const storageMb = club.storageLimitMb ?? DEFAULT_LIMITS.storageMb;
  return {
    members: club.memberLimit ?? (starting ? STARTER_LIMITS.members : DEFAULT_LIMITS.members),
    books: club.bookLimit ?? (starting ? STARTER_LIMITS.books : null),
    storageMb,
    storageBytes: storageMb * 1024 * 1024,
  };
}

/** Only an invite page is allowed as the place to continue to after signing up or logging in. */
export const safeNext = (next: unknown): string | null =>
  typeof next === 'string' && /^\/join\/[A-Za-z0-9_-]{6,40}$/.test(next) ? next : null;
