import drawn from './cover-colours.json';

/** Cloth colours; each carries cream lettering at well over 4.5:1. */
const CLOTH = ['#1f4d3a', '#6b4430', '#7a1f2b', '#243b63', '#4d3259', '#6d470d', '#25565b', '#454527', '#5c2a2a', '#2e3b47'];

/** The same book always looks the same; different books differ. */
export function bindingFor(title: string) {
  let hash = 2166136261;
  for (const char of title) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619) >>> 0;
  return {
    colour: CLOTH[hash % CLOTH.length]!,
    height: 11 + ((hash >>> 8) % 7) * 0.5,
    width: 2.75 + (title.length > 26 ? 0.7 : ((hash >>> 16) % 4) * 0.2),
  };
}

const DRAWN = drawn as Record<string, string>;

/** The spine takes its colour from the cover, where there is one; all are dark enough for the title. */
export const spineStyle = (title: string, cover?: { coverImage?: string | null; coverColour?: string | null }) => {
  const { colour, height, width } = bindingFor(title);
  return { background: cover?.coverColour ?? DRAWN[cover?.coverImage ?? ''] ?? colour, height: `${height}rem`, width: `${width}rem` };
};
