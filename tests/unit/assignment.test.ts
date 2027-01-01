import { describe, expect, it } from 'vitest';
import { selectBooks, selectForLateJoiner, type SelectionBook, type SelectionMember } from '@/server/services/assignment';
import { computeEndsAt, cycleLabel } from '@/server/services/dates';

const book = (id: string, genreId = 'g1'): SelectionBook => ({ id, genreId });
const member = (id: string, genreIds = ['g1'], history: [string, number][] = []): SelectionMember => ({
  id, genreIds, history: new Map(history),
});
const people = (n: number, genres = ['g1']) => Array.from({ length: n }, (_, i) => member(`m${i}`, genres));
const sizes = (groups: { memberIds: string[] }[]) => groups.map((g) => g.memberIds.length).sort((a, b) => b - a);

describe('selectBooks', () => {
  it('handles no members, one and two', () => {
    expect(selectBooks([], [book('a')], 20).groups).toEqual([]);
    expect(sizes(selectBooks(people(1), [book('a')], 20).groups)).toEqual([1]);
    expect(sizes(selectBooks(people(2), [book('a')], 20).groups)).toEqual([2]);
  });

  it('splits into balanced groups no larger than the maximum', () => {
    expect(sizes(selectBooks(people(20), [book('a')], 20).groups)).toEqual([20]);
    expect(sizes(selectBooks(people(21), [book('a')], 20).groups)).toEqual([11, 10]);
    const many = selectBooks(people(200), [book('a')], 20);
    expect(sizes(many.groups)).toEqual(Array(10).fill(20));
    expect(new Set(many.groups.flatMap((g) => g.memberIds)).size).toBe(200);
  });

  it('moves a lone reader into another chosen genre', () => {
    const members = [...people(3), member('solo', ['g2', 'g1'])];
    const result = selectBooks(members, [book('a'), book('b', 'g2')], 20);
    expect(sizes(result.groups)).toEqual([4]);
  });

  it('keeps a small group rather than leave someone without a book', () => {
    const result = selectBooks([...people(3), member('solo', ['g2'])], [book('a'), book('b', 'g2')], 20);
    expect(sizes(result.groups)).toEqual([3, 1]);
  });

  it('picks the book unread by most and sends the others elsewhere', () => {
    const members = [...people(3), member('read', ['g1', 'g2'], [['a', 1]])];
    const result = selectBooks(members, [book('a'), book('b', 'g2')], 20);
    const read = result.groups.find((g) => g.memberIds.includes('read'))!;
    expect(read.bookId).toBe('b');
  });

  it('never repeats a book while any unread one exists, even outside chosen genres', () => {
    const result = selectBooks([member('m', ['g1'], [['a', 1]])], [book('a'), book('z', 'g9')], 20);
    expect(result.groups[0]!.bookId).toBe('z');
    expect(result.repeats).toEqual([]);
  });

  it('repeats the book read longest ago when all have been read, and reports it', () => {
    const result = selectBooks([member('m', ['g1'], [['a', 200], ['b', 100]])], [book('a'), book('b')], 20);
    expect(result.groups[0]!.bookId).toBe('b');
    expect(result.repeats).toEqual([{ memberId: 'm', bookId: 'b' }]);
  });
});

describe('selectForLateJoiner', () => {
  const books = [book('a'), book('b', 'g2')];
  it('joins a matching group with space, preferring one that is still small', () => {
    const groups = [{ id: 'big', bookId: 'a', size: 8 }, { id: 'small', bookId: 'a', size: 2 }];
    expect(selectForLateJoiner(member('m'), books, groups, 20)).toEqual({ groupId: 'small', bookId: 'a' });
  });
  it('opens a new group when the matching ones are full or already read', () => {
    expect(selectForLateJoiner(member('m'), books, [{ id: 'x', bookId: 'a', size: 20 }], 20)).toEqual({ newGroupForBookId: 'a', repeat: false });
    const read = member('m', ['g1', 'g2'], [['a', 1]]);
    expect(selectForLateJoiner(read, books, [{ id: 'x', bookId: 'a', size: 2 }], 20)).toEqual({ newGroupForBookId: 'b', repeat: false });
  });
  it('returns nothing only when there are no books', () => {
    expect(selectForLateJoiner(member('m'), [], [], 20)).toBeNull();
  });
});

describe('cycle dates', () => {
  it('ends at 00:05 UTC on the 1st, extending short months', () => {
    expect(computeEndsAt(new Date('2027-01-05T12:00:00Z')).toISOString()).toBe('2027-02-01T00:05:00.000Z');
    expect(computeEndsAt(new Date('2027-01-22T00:00:00Z')).toISOString()).toBe('2027-02-01T00:05:00.000Z');
    expect(computeEndsAt(new Date('2027-01-22T00:00:01Z')).toISOString()).toBe('2027-03-01T00:05:00.000Z');
    expect(computeEndsAt(new Date('2027-12-28T00:00:00Z')).toISOString()).toBe('2028-02-01T00:05:00.000Z');
    expect(computeEndsAt(new Date('2027-02-01T00:05:00Z')).toISOString()).toBe('2027-03-01T00:05:00.000Z');
  });
  it('labels the cycle with the month it is read in', () => {
    expect(cycleLabel(new Date('2027-02-01T00:05:00Z'))).toBe('January 2027');
    expect(cycleLabel(new Date('2028-01-01T00:05:00Z'))).toBe('December 2027');
  });
});
