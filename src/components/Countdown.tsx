'use client';

import { useSyncExternalStore } from 'react';

const subscribe = (notify: () => void) => {
  const timer = setInterval(notify, 30_000);
  return () => clearInterval(timer);
};

export function Countdown({ endsAt, label }: { endsAt: string; label: string }) {
  // Rounded to the minute so the snapshot is stable between ticks.
  const minutes = useSyncExternalStore(
    subscribe,
    () => Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 60_000)),
    () => null,
  );
  if (minutes === null) return null;
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  const remaining = days ? `${plural(days, 'day')} ${plural(hours, 'hour')}` : hours ? plural(hours, 'hour') : plural(minutes, 'minute');
  return (
    <p>
      {label} in <strong>{remaining}</strong>, on{' '}
      {new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' }).format(new Date(endsAt))}.
    </p>
  );
}
