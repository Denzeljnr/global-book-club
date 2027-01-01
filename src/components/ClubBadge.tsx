import type { CLUB_EMBLEMS } from '@/lib/clubs';

/** Original line drawings, one per emblem, on a 24-unit grid. */
const DRAWINGS: Record<(typeof CLUB_EMBLEMS)[number], string> = {
  leaf: 'M5 19C5 10 10 5 19 5c0 9-5 14-14 14zm0 0c3-5 6-8 10-10',
  owl: 'M6 5l3 2h6l3-2v9a6 6 0 01-12 0zM9.5 10a1.4 1.4 0 100 .1M14.5 10a1.4 1.4 0 100 .1M11 13l1 1.5 1-1.5',
  key: 'M8 8a4 4 0 100 8 4 4 0 000-8zm4 4h8m-3 0v3m3-3v2',
  lamp: 'M8 4h8l3 8H5zM12 12v7m-4 1h8',
  moon: 'M15 4a8 8 0 100 16 9 9 0 010-16z',
  quill: 'M19 4c-7 1-11 6-12 13l-2 3m2-3c5 0 10-4 12-13M9 13h6',
  compass: 'M12 3a9 9 0 100 18 9 9 0 000-18zm3.5 5.5l-2 5-5 2 2-5z',
  acorn: 'M6 10h12c0-3-3-4-6-4s-6 1-6 4zm1 0c0 5 2 8 5 10 3-2 5-5 5-10M12 6V3',
};

export function ClubBadge({ club, size = 44 }: { club: { colour: string; emblem: string }; size?: number }) {
  return (
    <span className="club-badge" style={{ background: club.colour, width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size * 0.7} height={size * 0.7} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d={DRAWINGS[club.emblem as keyof typeof DRAWINGS] ?? DRAWINGS.leaf} />
      </svg>
    </span>
  );
}
