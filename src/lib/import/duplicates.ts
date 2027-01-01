// Spotting the same book under a slightly different spelling.
import { fold } from '../list';

export type Named = { title: string; author: string };

const words = (value: string) => fold(value).replace(/&/g, ' and ').replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const titleKey = (title: string) => words(title).join(' ').replace(/^(the|a|an) /, '');

/** Volume and part numbers, which make otherwise identical titles different books. */
const numbers = (key: string) => key.split(' ').filter((w) => /^(\d+|[ivx]+)$/.test(w)).join(' ');

/** How many single-letter changes (swapping two neighbours counts as one) turn one into the other. */
export function distance(a: string, b: string): number {
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2]! + 1);
      row.push(cost);
    }
    [before, previous] = [previous, row];
  }
  return previous[b.length]!;
}

export function similarTitle(a: string, b: string): boolean {
  const short = (t: string) => titleKey(t.split(/[:(]| [-–—] /)[0]!);
  const [x, y] = [titleKey(a), titleKey(b)];
  if (!x || !y || numbers(x) !== numbers(y)) return false;
  // A subtitle on one side only ("Frankenstein: or, The Modern Prometheus").
  if (x === y || short(a) === y || short(b) === x) return true;
  const longest = Math.max(x.length, y.length);
  return longest >= 5 && distance(x, y) <= Math.max(1, Math.floor(longest / 8));
}

/** Surnames decide; an unknown author matches anyone. */
export function similarAuthor(a: string, b: string): boolean {
  const surname = (author: string) => words(author.includes(',') ? author.split(',')[0]! : author).filter((w) => !/^(jr|sr)$/.test(w)).at(-1);
  const [x, y] = [surname(a), surname(b)];
  if (!x || !y || x === 'unknown' || y === 'unknown') return true;
  return x === y || (Math.min(x.length, y.length) >= 4 && distance(x, y) <= (Math.max(x.length, y.length) >= 7 ? 2 : 1));
}

export const isDuplicate = (a: Named, b: Named) => similarTitle(a.title, b.title) && similarAuthor(a.author, b.author);
