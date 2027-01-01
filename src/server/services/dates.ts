const DAY = 86_400_000;

/** 00:05 UTC on the 1st of next month, or of the month after if under 10 days remain. */
export function computeEndsAt(start: Date): Date {
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth();
  const nextMonth = Date.UTC(y, m + 1, 1);
  const skip = nextMonth - start.getTime() < 10 * DAY ? 2 : 1;
  return new Date(Date.UTC(y, m + skip, 1, 0, 5));
}

/** The month the cycle is mostly read in: the one before it ends. */
export function cycleLabel(endsAt: Date): string {
  const month = new Date(Date.UTC(endsAt.getUTCFullYear(), endsAt.getUTCMonth() - 1, 1));
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(month);
}
