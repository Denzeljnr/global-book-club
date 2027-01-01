// Shared by every searchable list: what the address says, and filtering small lists that belong
// to one person or one club (the site-wide lists are filtered by the database).
export const PAGE_SIZE = 20;

export type Params = Record<string, string | string[] | undefined>;

export const param = (params: Params, name: string): string => {
  const value = params[name];
  return (typeof value === 'string' ? value : '').trim().slice(0, 100);
};

export const pageNumber = (params: Params, prefix = '') => Math.max(1, Math.trunc(Number(param(params, `${prefix}page`))) || 1);

/** One of the allowed values, or the first of them. */
export const oneOf = <T extends string>(value: string, allowed: readonly T[]): T =>
  allowed.includes(value as T) ? (value as T) : allowed[0]!;

/** Ignores capitals and accents, like app.fold() in the database. */
export const fold = (value: string) =>
  value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd');

export const matches = (q: string, ...texts: string[]) => !q || texts.some((text) => fold(text).includes(fold(q)));

/** The page asked for, or the last one there is. */
export function clampPage(page: number, total: number) {
  return Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
}

export function slicePage<T>(items: T[], wanted: number) {
  const page = clampPage(wanted, items.length);
  return { rows: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: items.length, page };
}
